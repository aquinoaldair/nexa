// Ejecutar programas como git o gh de forma segura: sin terminal (argumentos separados, nada se
// interpreta) y con errores claros. Es la misma idea del "sobre cerrado" de los agentes.

import { execFileSync } from "node:child_process";
import { NexaError } from "./errors.js";

export interface ExecOptions {
  cwd?: string;
  input?: string; // texto que se le pasa al programa por su entrada estándar
  env?: Record<string, string>; // variables que se agregan a las del proceso
}

// Ejecuta y devuelve la salida (sin espacios al final). Si falla, lanza un NexaError con el motivo.
export function run(program: string, args: string[], opts: ExecOptions = {}): string {
  try {
    return execFileSync(program, args, {
      cwd: opts.cwd,
      input: opts.input,
      env: opts.env ? { ...process.env, ...opts.env } : undefined,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { stderr?: string; stdout?: string };
    if (err.code === "ENOENT") throw new NexaError(`"${program}" no está instalado o no está en el PATH`);
    // Algunas herramientas (como tsc) escriben sus errores en la salida normal, no en la de errores.
    const why = (err.stderr?.trim() || err.stdout?.trim() || err.message || "").split("\n").slice(-3).join("\n  ");
    throw new NexaError(`Falló: ${program} ${args.slice(0, 2).join(" ")}\n  ${why}`);
  }
}

// Igual que run, pero devuelve null en vez de fallar. Útil para preguntar "¿existe esto?".
export function tryRun(program: string, args: string[], opts: ExecOptions = {}): string | null {
  try {
    return run(program, args, opts);
  } catch {
    return null;
  }
}
