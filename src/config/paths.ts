// Dónde viven los archivos de configuración.

import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

export const PROJECT_CONFIG_FILE = ".nexa.yml";

// Respeta XDG_CONFIG_HOME (estándar en Linux); si no está, usa ~/.config.
export function globalConfigPath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "nexa", "config.yml");
}

// La raíz del repo git donde estás parado (aunque estés en una subcarpeta).
// Devuelve null si no estás dentro de un repo git.
export function findRepoRoot(cwd: string = process.cwd()): string | null {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}
