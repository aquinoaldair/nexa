// Piezas puras de `nexa task edit`: si un task se puede editar y qué cambios estorban. No ejecutan nada.

import type { TaskPr } from "./clean.js";

// Un task abierto se puede editar mientras su PR no esté cerrado. Si ya se unió, el cambio es otro task.
// label: como le dice la forja ("PR" en GitHub, "MR" en GitLab).
export function editBlocker(number: number, pr: TaskPr | null, label = "PR"): string | null {
  if (pr?.state === "MERGED") {
    return `El ${label} #${pr.number} del task #${number} ya se unió: lo que quieras cambiar ahora es un task nuevo (nexa task new).`;
  }
  if (pr?.state === "CLOSED") {
    return `El ${label} #${pr.number} del task #${number} se cerró sin unir. Reábrelo para seguir con este task, o límpialo con: nexa task clean ${number}`;
  }
  return null;
}

// Cambios sin commit en el worktree que NO son la spec ni la entrevista (de `git status --porcelain`).
// Esos estorban: nexa va a hacer commit de la spec nueva y no debe llevarse nada más.
export function changesOutside(porcelain: string[], specsDir: string): string[] {
  const prefix = specsDir.replace(/\/$/, "") + "/";
  return porcelain.filter((l) => !porcelainPath(l).startsWith(prefix));
}

// La ruta de un renglón de `git status --porcelain` ("XY ruta"). No se corta en una posición fija:
// si la salida se recortó, el primer renglón pierde su espacio inicial (" M a" → "M a").
export function porcelainPath(line: string): string {
  return line.replace(/^\s*\S{1,2}\s+/, "").replace(/^"|"$/g, "");
}
