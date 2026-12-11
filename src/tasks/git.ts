// La "foto" de los archivos con cambios según git. Sirve para detectar si una IA tocó algo
// que no debía: se toma una foto antes, otra después, y se comparan.

import { execFileSync } from "node:child_process";

// Archivos con cambios (sin .nexa/, que está ignorado). Cada renglón es "XY ruta" de git status.
export function gitChanges(root: string): Set<string> {
  const out = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8" });
  return new Set(out.split("\n").filter(Boolean));
}

// Lo que aparece en `now` y no estaba en `before`.
export function newChanges(before: Set<string>, now: Set<string>): string[] {
  return [...now].filter((l) => !before.has(l));
}
