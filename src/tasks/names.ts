// Los nombres de un task oficial. Todo sale del número del issue y del nombre del borrador,
// así no hace falta guardar estado aparte: `nexa task run 1` podrá encontrar su rama y su mesa
// con solo el número.
//
//   rama        task/1-mostrar-quien-va-ganando
//   mesa        ~/personal/marcador-demo-tasks/1-mostrar-quien-va-ganando/
//   plano       specs/1-mostrar-quien-va-ganando/spec.md   (dentro de la rama)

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
    // Las mesas viven AL LADO del repo, no dentro: así no ensucian tu carpeta ni tu git status.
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

// El cuerpo del issue: el plano completo, más una nota de dónde quedó archivado.
export function issueBody(specText: string, specUrl?: string): string {
  const where = specUrl
    ? `📐 Plano archivado en [${specUrl.split("/blob/")[1] ?? specUrl}](${specUrl}).`
    : "📐 El plano se está archivando en su rama…";
  return `${specText.trim()}\n\n---\n${where}\n\n_Creado con nexa._\n`;
}
