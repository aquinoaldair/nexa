// El worktree de un task por su número: <repo>-tasks/<n>-<nombre>/. Funciona desde el repo o desde
// cualquier worktree, sin guardar estado aparte (todo sale del número).

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { worksRoot } from "./names.js";
import { mainRepoRoot } from "./project-command.js";

// "12" -> 12, o un error que dice cómo se escribe.
export function taskNumber(arg: string, example: string): number {
  const number = Number(arg);
  if (!Number.isInteger(number) || number < 1) throw new NexaError(`"${arg}" no es un número de task. Ejemplo: ${example}`);
  return number;
}

export function findWorktree(number: number): string {
  const here = findRepoRoot();
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  // --git-common-dir apunta al .git del repo principal, aunque estés dentro de un worktree.
  const dir = worksRoot(mainRepoRoot(here));
  const entry = existsSync(dir) ? readdirSync(dir).find((d) => d.startsWith(`${number}-`)) : undefined;
  if (!entry) throw new NexaError(`No encuentro el worktree del task #${number} en ${dir}. ¿Lo abriste con nexa task open?`);
  return join(dir, entry);
}
