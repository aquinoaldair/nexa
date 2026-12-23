// El worktree de un task por su número: <repo>-tasks/<n>-<nombre>/. Funciona desde el repo o desde
// cualquier worktree, sin guardar estado aparte (todo sale del número).

import { existsSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { parseTaskBranch } from "./checks.js";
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
export function mainRoot(cwd?: string): string {
  const here = findRepoRoot(cwd);
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  return mainRepoRoot(here);
}

// La carpeta del task, solo si de verdad es de ese task: un worktree de este repo con su rama activa. El
// nombre de la carpeta no basta: alguien pudo cambiar de rama dentro, y nexa correría otro task.
function existingWorktree(main: string, number: number): string | null {
  const dir = worksRoot(main);
  const entries = existsSync(dir) ? readdirSync(dir).filter((d) => d.startsWith(`${number}-`)) : [];
  const found = entries.map((d) => ({ path: join(dir, d), problem: worktreeProblem(main, join(dir, d), number) }));
  const good = found.filter((f) => !f.problem);
  if (good.length === 1) return good[0]!.path;
  if (!found.length) return null;
  if (good.length > 1) {
    throw new NexaError(`Hay más de un worktree para el task #${number}; deja solo uno:\n  ${good.map((f) => f.path).join("\n  ")}`);
  }
  throw new NexaError(`${found.map((f) => `${f.path} ${f.problem}`).join("\n  ")}\n  No hice nada con el task #${number}.`);
}

function worktreeProblem(main: string, path: string, number: number): string | null {
  const top = tryRun("git", ["rev-parse", "--show-toplevel"], { cwd: path });
  if (!top || realpathSync(top) !== realpathSync(path) || realpathSync(mainRepoRoot(path)) !== realpathSync(main)) {
    return "no es un worktree de este repo. Si es una carpeta que sobró, muévela o bórrala.";
  }
  return branchProblem(run("git", ["branch", "--show-current"], { cwd: path }), number);
}

// ¿La rama activa es la del task? Devuelve qué está mal y cómo arreglarlo, o null.
export function branchProblem(branch: string, number: number): string | null {
  if (parseTaskBranch(branch)?.number === number) return null;
  const what = branch ? `tiene activa la rama ${branch}, que no es la del task #${number}` : "no tiene ninguna rama activa (¿un rebase a medias?)";
  return `${what}. Regresa a la suya con git switch task/${number}-… y vuelve a correr.`;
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
