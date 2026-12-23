// Los proyectos donde has usado nexa en esta máquina, para que `nexa stats` los junte. Es una lista de
// carpetas en ~/.local/state/nexa/proyectos (o $XDG_STATE_HOME): nada más, y no sale de aquí.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export function projectsPath(): string {
  return join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "nexa", "proyectos");
}

export function knownProjects(): string[] {
  const file = projectsPath();
  if (!existsSync(file)) return [];
  return [...new Set(readFileSync(file, "utf8").split("\n").filter(Boolean))];
}

// Si no se puede anotar, no pasa nada: solo faltará en las estadísticas hasta la próxima vez.
export function rememberProject(mainRoot: string): void {
  try {
    if (knownProjects().includes(mainRoot)) return;
    mkdirSync(dirname(projectsPath()), { recursive: true });
    appendFileSync(projectsPath(), `${mainRoot}\n`);
  } catch {
    // una estadística nunca detiene un task
  }
}
