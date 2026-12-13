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

// Los últimos N renglones de una salida larga.
export function tail(text: string, n = 15): string {
  return text.trimEnd().split("\n").slice(-n).join("\n");
}

// Lo que explica POR QUÉ falló algo. Muchas herramientas ponen el resumen al final ("# fail 2")
// y el detalle arriba, así que primero buscamos los renglones que suelen marcar un fallo
// (de node, jest/vitest, phpunit, tsc...). Si no hay ninguno, usamos los últimos renglones.
const FAILURE_LINE = /^\s*(not ok\b|FAIL\b|FAILED\b|✗|×|✖)|\berror\b|AssertionError|expected/i;

// Quita los códigos de color de la terminal (\x1b[32m...). Herramientas como `php artisan test`
// o Docker los mandan aunque nadie esté mirando, y ensucian los logs y el resumen de fallos:
// un "FAILED" pintado de rojo no empieza con "FAILED" y no se reconocería.
const ANSI = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

export function failureSummary(text: string, max = 12): string {
  const lines = text.trimEnd().split("\n");
  const hits = lines.filter((l) => FAILURE_LINE.test(l)).map((l) => l.trimEnd());
  if (hits.length === 0) return tail(text, max);
  const shown = hits.slice(0, max);
  if (hits.length > max) shown.push(`… y ${hits.length - max} renglones más en el log`);
  return shown.join("\n");
}
