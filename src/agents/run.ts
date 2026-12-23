// runAgent: la ÚNICA puerta por la que nexa ejecuta una IA.
// El resto de nexa solo dice "que el rol X haga esto"; no sabe qué CLI hay detrás.

import { spawn } from "node:child_process";
import { AgentError, ConfigError } from "../errors.js";
import { DEFAULT_EFFORT, ROLE_PERMISSIONS } from "../config/defaults.js";
import type { Agent, PermissionLevel, ResolvedConfig, RoleName } from "../config/schema.js";
import { buildArgv, effortProblem, resolveEffort, resolveModel, type Mode } from "./template.js";

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

// Linux limita cada argumento a 128 KiB. Dejamos margen y fallamos con un mensaje claro.
// (Los prompts grandes, como un diff para el reviewer, se pasarán por archivo en un paso futuro.)
const MAX_PROMPT_BYTES = 100_000;

export interface AgentTarget {
  agentName: string;
  agent: Agent;
  model?: string;
  effort?: string;
  effortExplicit?: boolean;
}

export interface AgentResult {
  exitCode: number;
  stdout: string; // vacío en modo interactivo: la salida va directo a tu terminal
  stderr: string;
  durationMs: number;
}

export interface RunOptions {
  mode: Mode;
  cwd?: string;
  timeoutMs?: number; // solo aplica a headless; una conversación interactiva dura lo que tú quieras
  permission?: PermissionLevel; // las llaves; runAgent las pone según el rol
}

// Rol -> agente + modelo, según la config ya combinada.
export function resolveRole(config: ResolvedConfig, role: RoleName): AgentTarget {
  const r = config.roles[role];
  const agent = config.agents[r.agent];
  if (!agent) throw new ConfigError(`El rol "${role}" usa el agente "${r.agent}", que no existe`);
  const { effort, explicit } = resolveEffort(r, DEFAULT_EFFORT[role]);
  return { agentName: r.agent, agent, model: resolveModel(r, agent), effort, effortExplicit: explicit };
}

// El esfuerzo que de verdad se va a usar en ese modo: el pedido, o undefined si el agente no sabe
// recibirlo (entonces usa el suyo). Uno pedido explícitamente que no se puede aplicar falla al ejecutar.
export function appliedEffort(target: AgentTarget, mode: Mode): string | undefined {
  if (!target.effort) return undefined;
  return effortProblem(target.agentName, target.agent, mode) && !target.effortExplicit ? undefined : target.effort;
}

// "claude · opus · esfuerzo high": para mostrar quién trabaja en cada rol.
export function roleLabel(config: ResolvedConfig, role: RoleName, mode: Mode): string {
  const t = resolveRole(config, role);
  const effort = appliedEffort(t, mode);
  return [t.agentName, t.model, effort ? `esfuerzo ${effort}` : undefined].filter(Boolean).join(" · ");
}

// Ejecuta un agente concreto. Útil directamente para `nexa agents test`.
export function runTarget(target: AgentTarget, prompt: string, opts: RunOptions): Promise<AgentResult> {
  if (Buffer.byteLength(prompt) > MAX_PROMPT_BYTES) {
    throw new AgentError(`Prompt demasiado grande (${Buffer.byteLength(prompt)} bytes, máximo ${MAX_PROMPT_BYTES})`);
  }

  const [program, ...args] = buildArgv(target.agentName, target.agent, opts.mode, prompt, {
    model: target.model,
    effort: target.effort,
    effortExplicit: target.effortExplicit,
    permission: opts.permission,
  });
  const started = Date.now();

  // En interactivo, Ctrl+C es para la IA (p. ej. cancelar su respuesta), no para matar a nexa.
  // Mientras ella tiene la terminal, nexa ignora esa señal; al terminar, la vuelve a escuchar.
  const headless = opts.mode === "headless";
  const ignoreSigint = () => {};
  if (!headless) process.on("SIGINT", ignoreSigint);

  return new Promise((resolve, reject) => {
    // spawn(programa, [args]) SIN shell: los argumentos llegan tal cual al programa.
    const child = spawn(program, args, {
      cwd: opts.cwd,
      // headless: capturamos la salida.  interactive: el agente usa tu terminal directamente.
      stdio: headless ? ["ignore", "pipe", "pipe"] : "inherit",
      // headless: el agente va en su PROPIO grupo de procesos, para poder terminarlo junto con
      // todo lo que lance (tests, servidores...). Si no, esos procesos quedarían huérfanos.
      detached: headless,
    });

    // Terminar al grupo entero: el agente y todo lo que lanzó.
    const killGroup = (signal: NodeJS.Signals) => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        // el grupo ya no existe: no hay nada que terminar
      }
    };
    // Ctrl+C mientras el agente trabaja solo: como está en otro grupo, la señal no le llega;
    // nexa lo termina y sale.
    const onSigint = () => {
      killGroup("SIGTERM");
      process.exit(130);
    };
    // Lo mismo si se cierra la terminal o alguien termina nexa: el agente no debe quedar trabajando solo.
    if (headless) for (const s of STOP_SIGNALS) process.on(s, onSigint);
    const restore = () => {
      process.off("SIGINT", ignoreSigint);
      for (const s of STOP_SIGNALS) process.off(s, onSigint);
    };

    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => (stdout += d));
    child.stderr?.on("data", (d) => (stderr += d));

    let timedOut = false;
    const timer =
      opts.mode === "headless" && opts.timeoutMs
        ? setTimeout(() => {
            timedOut = true;
            killGroup("SIGTERM");
            // Si alguno se resiste, a los 5 segundos se termina a la fuerza.
            setTimeout(() => killGroup("SIGKILL"), 5000).unref();
          }, opts.timeoutMs)
        : undefined;

    child.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      restore();
      reject(
        err.code === "ENOENT"
          ? new AgentError(`"${program}" no está instalado o no está en el PATH`)
          : new AgentError(`No se pudo ejecutar "${program}": ${err.message}`),
      );
    });

    // El agente salió: lo que haya dejado corriendo en su grupo ya no tiene dueño. Se limpia aquí
    // ("exit") y no en "close", porque "close" espera a que se cierre la salida, y un hijo que
    // la heredó la mantendría abierta para siempre.
    child.on("exit", () => {
      if (headless) killGroup("SIGTERM");
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      restore();
      if (timedOut) {
        reject(new AgentError(`"${program}" no terminó en ${Math.round(opts.timeoutMs! / 1000)}s (timeout)`));
        return;
      }
      resolve({ exitCode: code ?? 1, stdout, stderr, durationMs: Date.now() - started });
    });
  });
}

// La función que usarán los pasos siguientes.
// Las llaves NO vienen del que llama: salen de ROLE_PERMISSIONS según el rol, y solo en headless
// (en interactivo tú apruebas cada acción en la conversación).
export function runAgent(
  config: ResolvedConfig,
  role: RoleName,
  prompt: string,
  opts: Omit<RunOptions, "permission">,
): Promise<AgentResult> {
  const permission = opts.mode === "headless" ? ROLE_PERMISSIONS[role] : undefined;
  return runTarget(resolveRole(config, role), prompt, { ...opts, permission });
}
