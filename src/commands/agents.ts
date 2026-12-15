// `nexa agents list | preview | test`

import { loadConfig } from "../config/load.js";
import { ROLE_PERMISSIONS } from "../config/defaults.js";
import { findRepoRoot } from "../config/paths.js";
import { ROLE_NAMES, type RoleName } from "../config/schema.js";
import { ConfigError } from "../errors.js";
import { appliedEffort, resolveRole, runTarget, type AgentTarget } from "../agents/run.js";
import { buildArgv, type Mode } from "../agents/template.js";

// El modo en que trabaja cada rol: el planner platica contigo; los demás trabajan solos.
const ROLE_MODE: Record<RoleName, Mode> = { planner: "interactive", spec_writer: "headless", coder: "headless", reviewer: "headless" };

// nexa agents list: qué agentes hay, y qué agente, modelo y esfuerzo usa cada rol.
export function runAgentsList(): void {
  const config = loadConfig();
  console.log("Agentes");
  for (const [name, agent] of Object.entries(config.agents)) {
    const roles = ROLE_NAMES.filter((r) => config.roles[r].agent === name);
    const model = agent.default_model ? `default_model: ${agent.default_model}` : "modelo: el default del CLI";
    console.log(`  ${name.padEnd(10)} ${model.padEnd(32)} roles: ${roles.join(", ") || "—"}`);
  }
  console.log("\nRoles");
  for (const role of ROLE_NAMES) {
    const t = resolveRole(config, role);
    const effort = appliedEffort(t, ROLE_MODE[role]);
    const why = t.effort && !effort ? ` (${t.agentName} no recibe esfuerzo: usa el suyo)` : "";
    console.log(
      `  ${role.padEnd(12)} ${t.agentName.padEnd(9)} modelo: ${(t.model ?? "el del CLI").padEnd(12)} esfuerzo: ${effort ?? "el del CLI"}${why}`,
    );
  }
}

// nexa agents preview <rol> [prompt]: muestra el comando exacto SIN ejecutarlo.
export function runAgentsPreview(role: string, prompt: string, opts: { mode: Mode }): void {
  if (!ROLE_NAMES.includes(role as RoleName)) {
    throw new ConfigError(`Rol desconocido "${role}". Roles: ${ROLE_NAMES.join(", ")}`);
  }
  const config = loadConfig();
  const t = resolveRole(config, role as RoleName);
  const permission = opts.mode === "headless" ? ROLE_PERMISSIONS[role as RoleName] : undefined;
  const argv = buildArgv(t.agentName, t.agent, opts.mode, prompt, {
    model: t.model,
    effort: t.effort,
    effortExplicit: t.effortExplicit,
    permission,
  });

  console.log(`rol:     ${role}`);
  console.log(`agente:  ${t.agentName}`);
  console.log(`modelo:  ${t.model ?? "(default del CLI)"}`);
  console.log(`esfuerzo: ${appliedEffort(t, opts.mode) ?? "(default del CLI)"}`);
  console.log(`modo:    ${opts.mode}`);
  console.log(`llaves:  ${permission ?? "ninguna (en interactivo tú apruebas cada acción)"}`);
  console.log("argv (cada línea es UN argumento que recibe el programa):");
  argv.forEach((a, i) => console.log(`  [${i}] ${JSON.stringify(a)}`));
}

// nexa agents test [nombres...]: le pide a cada agente que responda OK.
export async function runAgentsTest(names: string[], opts: { timeout: string }): Promise<void> {
  const config = loadConfig();
  const selected = names.length ? names : Object.keys(config.agents);
  for (const n of selected) {
    if (!config.agents[n]) throw new ConfigError(`Agente desconocido "${n}". Agentes: ${Object.keys(config.agents).join(", ")}`);
  }

  // Algunos agentes (como codex) se niegan a trabajar fuera de un repo git, como medida de
  // seguridad: ahí sus cambios no se pueden deshacer. No desactivamos esa protección;
  // avisamos antes, y la prueba sigue para los agentes que no la tienen.
  if (!findRepoRoot()) {
    console.log(
      "⚠ No estás dentro de un repo git. Algunos agentes (como codex) se niegan a trabajar fuera de uno.\n" +
        "  Si alguno falla por eso, corre este comando dentro de un repo.\n",
    );
  }

  const timeoutMs = Number(opts.timeout) * 1000;
  const prompt = "Responde únicamente con la palabra OK, sin nada más.";
  console.log(`Probando ${selected.join(", ")} (timeout ${opts.timeout}s, en paralelo)...\n`);

  // Lanzamos todos a la vez (más rápido) y luego imprimimos en orden.
  const results = await Promise.all(
    selected.map(async (name) => {
      const agent = config.agents[name];
      const target: AgentTarget = { agentName: name, agent, model: agent.default_model };
      try {
        const r = await runTarget(target, prompt, { mode: "headless", timeoutMs });
        const secs = (r.durationMs / 1000).toFixed(1);
        if (r.exitCode !== 0) {
          const why = (r.stderr || r.stdout).trim().split("\n").slice(-1)[0] || "sin detalle";
          return `✗ ${name.padEnd(10)} salió con código ${r.exitCode} en ${secs}s: ${why}`;
        }
        const said = r.stdout.trim().split("\n").filter(Boolean).slice(-1)[0] ?? "";
        const mark = /\bOK\b/.test(said) ? "✓" : "?";
        return `${mark} ${name.padEnd(10)} respondió en ${secs}s: ${JSON.stringify(said.slice(0, 60))}`;
      } catch (e) {
        return `✗ ${name.padEnd(10)} ${(e as Error).message}`;
      }
    }),
  );
  results.forEach((line) => console.log(line));
  if (results.some((l) => l.startsWith("✗"))) process.exitCode = 1;
}
