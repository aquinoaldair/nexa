// Piezas puras de `nexa task check`: no ejecutan nada, solo interpretan textos.
// Así se pueden probar con tests rápidos, sin repos ni git de verdad.

// Conventional Commits: "tipo(scope opcional)!: descripción".
const CONVENTIONAL = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?: \S/;

export function isConventional(subject: string): boolean {
  return CONVENTIONAL.test(subject);
}

// "task/1-mostrar-quien-va-ganando" -> { number: 1, slug: "mostrar-quien-va-ganando" }
export function parseTaskBranch(branch: string): { number: number; slug: string } | null {
  const m = /^task\/(\d+)-(.+)$/.exec(branch.trim());
  return m ? { number: Number(m[1]), slug: m[2] } : null;
}

// Salida de `git merge-tree --write-tree --name-only A B`:
//   sin choques:  "<árbol>\n"
//   con choques:  "<árbol>\n<archivo1>\n<archivo2>\n\n<mensajes informativos>"
// Devuelve la lista de archivos en conflicto (vacía si no hay).
export function parseMergeTreeConflicts(output: string): string[] {
  const lines = output.split("\n");
  const files: string[] = [];
  for (const line of lines.slice(1)) {
    if (line.trim() === "") break; // la línea vacía separa los archivos de los mensajes
    files.push(line.trim());
  }
  return files;
}

// Los últimos N renglones de una salida larga: lo que normalmente explica por qué algo falló.
export function tail(text: string, n = 15): string {
  return text.trimEnd().split("\n").slice(-n).join("\n");
}
