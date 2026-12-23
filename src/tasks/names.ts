// Los nombres de un task abierto. Todo sale del número del issue y del nombre del borrador,
// así no hace falta guardar estado aparte: `nexa task run 1` podrá encontrar su rama y su worktree
// con solo el número.
//
//   rama      task/1-mostrar-quien-va-ganando
//   worktree  ~/personal/marcador-demo-tasks/1-mostrar-quien-va-ganando/
//   spec      specs/1-mostrar-quien-va-ganando/spec.md   (dentro de la rama)

import { dependencyWarning } from "./depends.js";
import { basename, dirname, join } from "node:path";

export interface TaskNames {
  number: number;
  id: string; // "1-mostrar-quien-va-ganando"
  branch: string;
  worktree: string; // absoluta
  specsDir: string; // relativa a la raíz del repo
}

export function taskNames(repoRoot: string, number: number, slug: string): TaskNames {
  const id = `${number}-${slug}`;
  return {
    number,
    id,
    branch: `task/${id}`,
    // Los worktrees viven AL LADO del repo, no dentro: así no ensucian tu carpeta ni tu git status.
    worktree: join(worksRoot(repoRoot), id),
    specsDir: join("specs", id),
  };
}

// ~/personal/marcador-demo  ->  ~/personal/marcador-demo-tasks
export function worksRoot(repoRoot: string): string {
  return join(dirname(repoRoot), `${basename(repoRoot)}-tasks`);
}

// "https://github.com/aquinoaldair/marcador-demo/issues/12" -> 12
export function issueNumberFromUrl(url: string): number {
  const m = /\/issues\/(\d+)\s*$/.exec(url.trim());
  if (!m) throw new Error(`No pude leer el número del issue en: ${url}`);
  return Number(m[1]);
}

// El cuerpo del issue: la spec completa, más una nota de dónde quedó archivada.
export function issueBody(specText: string, specUrl?: string, extra?: string | null): string {
  const where = specUrl
    ? `📐 Spec archivada en [${specUrl.split("/blob/")[1] ?? specUrl}](${specUrl}).`
    : "📐 La spec se está archivando en su rama…";
  const warning = dependencyWarning(specText);
  return `${warning ? `> ${warning}\n\n` : ""}${specText.trim()}\n\n---\n${where}\n${extra ? `\n${extra}\n` : ""}\n_Creado con nexa._\n`;
}
