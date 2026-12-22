// El worktree de un task por su número: <repo>-tasks/<n>-<nombre>/. Funciona desde el repo o desde
// cualquier worktree, sin guardar estado aparte (todo sale del número).

import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run } from "../exec.js";
import { taskBranches } from "./clean.js";
import { taskNames, worksRoot } from "./names.js";
import { mainRepoRoot } from "./project-command.js";

// "12" -> 12, o un error que dice cómo se escribe.
export function taskNumber(arg: string, example: string): number {
  const number = Number(arg);
  if (!Number.isInteger(number) || number < 1) throw new NexaError(`"${arg}" no es un número de task. Ejemplo: ${example}`);
  return number;
}

// El repo principal, aunque estés dentro de un worktree (--git-common-dir apunta a su .git).
function mainRoot(cwd?: string): string {
  const here = findRepoRoot(cwd);
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  return mainRepoRoot(here);
}

function existingWorktree(main: string, number: number): string | null {
  const dir = worksRoot(main);
  const entry = existsSync(dir) ? readdirSync(dir).find((d) => d.startsWith(`${number}-`)) : undefined;
  return entry ? join(dir, entry) : null;
}

export function findWorktree(number: number, cwd?: string): string {
  const main = mainRoot(cwd);
  const found = existingWorktree(main, number);
  if (!found) {
    throw new NexaError(
      `No encuentro el worktree del task #${number} en ${worksRoot(main)}. ¿Lo abriste con nexa task open?\n` +
        `  Si lo abrió alguien con profile: product, todavía no tiene worktree: nexa task run ${number} lo crea.`,
    );
  }
  return found;
}

// El worktree del task, y si no existe, lo crea desde su rama. Pasa cuando lo abrió alguien con
// `profile: product`: su task open sube la rama con la spec, pero no prepara un worktree.
// No corre setup: task run lo prepara antes del primer intento.
export function ensureWorktree(number: number, cwd?: string): string {
  const main = mainRoot(cwd);
  return existingWorktree(main, number) ?? createTaskWorktree(main, number);
}

// Crea el worktree de un task desde su rama local o, si no hay, desde la del remoto (con seguimiento).
export function createTaskWorktree(main: string, number: number): string {
  const git = (...args: string[]) => run("git", args, { cwd: main });
  git("fetch", "--quiet", "--prune", "origin");
  const local = git("for-each-ref", "--format=%(refname:short)", "refs/heads/task/").split("\n").filter(Boolean);
  const remote = git("for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/task/").split("\n").filter(Boolean);
  const task = taskBranches([...local, ...remote]).find((t) => t.number === number);
  if (!task) {
    throw new NexaError(`No encuentro el task #${number}: no tiene worktree ni hay una rama task/${number}-… aquí o en el remoto.`);
  }
  const names = taskNames(main, number, task.slug);
  mkdirSync(worksRoot(main), { recursive: true });
  if (local.includes(task.branch)) git("worktree", "add", "--quiet", names.worktree, task.branch);
  else git("worktree", "add", "--quiet", "--track", "-b", task.branch, names.worktree, `origin/${task.branch}`);
  console.log(`  ✓ Worktree creado: ${names.worktree} (rama ${task.branch})`);
  return names.worktree;
}
