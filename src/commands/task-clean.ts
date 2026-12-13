// `nexa task clean [numero]`: quita los tasks terminados (mesa de trabajo, rama local y rama en GitHub).
//
//   sin número   limpia los tasks cuyo PR ya se unió: su trabajo está a salvo en la rama base
//   con número   también uno cerrado sin unir o sin PR (su trabajo se pierde; pide confirmación)
//
// Nunca toca un task con el PR abierto, con cambios sin commit o con commits que no están en el PR.
// Siempre muestra qué va a borrar y pregunta antes.

import { existsSync } from "node:fs";
import { relative, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { decideClean, parseWorktrees, pickPr, taskBranches, type CleanDecision, type TaskPr, type TaskState } from "../tasks/clean.js";

interface Options {
  yes?: boolean;
}

export async function runTaskClean(numero: string | undefined, opts: Options): Promise<void> {
  const here = findRepoRoot();
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  const explicit = numero === undefined ? null : Number(numero);
  if (explicit !== null && (!Number.isInteger(explicit) || explicit <= 0)) {
    throw new NexaError(`"${numero}" no es un número de task. Ejemplo: nexa task clean 3`);
  }

  const { main, byBranch } = parseWorktrees(run("git", ["worktree", "list", "--porcelain"], { cwd: here }));
  const root = main ?? here;
  const git = (...args: string[]) => run("git", args, { cwd: root });

  // Lo que hay en GitHub hoy: ramas (sin las borradas) y PRs de cada rama.
  git("fetch", "--quiet", "--prune", "origin");
  const local = git("for-each-ref", "--format=%(refname:short)", "refs/heads/task/").split("\n").filter(Boolean);
  const remote = git("for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/task/").split("\n").filter(Boolean);
  const prs = JSON.parse(
    run("gh", ["pr", "list", "--state", "all", "--limit", "500", "--json", "number,state,headRefName,headRefOid"], { cwd: root }),
  ) as { number: number; state: TaskPr["state"]; headRefName: string; headRefOid: string }[];

  let tasks: TaskState[] = taskBranches([...local, ...remote]).map((t) => {
    const worktree = byBranch.get(t.branch) ?? null;
    return {
      ...t,
      worktree,
      dirty: worktree !== null && existsSync(worktree) && run("git", ["status", "--porcelain"], { cwd: worktree }) !== "",
      localSha: tryRun("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${t.branch}`], { cwd: root }),
      remote: remote.includes(`origin/${t.branch}`),
      pr: pickPr(prs.filter((p) => p.headRefName === t.branch).map((p) => ({ number: p.number, state: p.state, headSha: p.headRefOid }))),
    };
  });
  if (explicit !== null) {
    tasks = tasks.filter((t) => t.number === explicit);
    if (!tasks.length) throw new NexaError(`No encuentro el task #${explicit}: no hay una rama task/${explicit}-… ni aquí ni en GitHub.`);
  }
  if (!tasks.length) {
    console.log("No hay tasks que limpiar: no hay ramas task/… ni aquí ni en GitHub.");
    return;
  }

  // Estás parado dentro de una mesa que se va a borrar: no se puede.
  const cwd = process.cwd();
  const inside = (t: TaskState) => t.worktree !== null && (cwd === t.worktree || cwd.startsWith(t.worktree + sep));
  const decisions = tasks.map((t): [TaskState, CleanDecision] => {
    const d = decideClean(t, explicit !== null);
    return d.clean && inside(t) ? [t, { ...d, clean: false, reason: `estás dentro de su mesa: sal a ${root}` }] : [t, d];
  });

  console.log("Tasks en este repo\n");
  const width = Math.max(...tasks.map((t) => `#${t.number} ${t.slug}`.length));
  for (const [t, d] of decisions) {
    const name = `#${t.number} ${t.slug}`.padEnd(width);
    console.log(`  ${d.clean ? "✓" : "·"} ${name}   ${d.status.padEnd(24)} ${d.clean ? "→ se limpia" : `→ se queda (${d.reason})`}`);
  }

  const chosen = decisions.filter(([, d]) => d.clean).map(([t]) => t);
  if (!chosen.length) {
    console.log("\nNada que limpiar.");
    return;
  }

  console.log("\nSe va a borrar:");
  for (const t of chosen) {
    if (t.worktree) console.log(`  - la mesa de trabajo  ${relative(root, t.worktree) || t.worktree}`);
    if (t.localSha) console.log(`  - la rama local       ${t.branch}`);
    if (t.remote) console.log(`  - la rama en GitHub   ${t.branch}`);
  }
  const unmerged = chosen.filter((t) => t.pr?.state !== "MERGED");
  if (unmerged.length) {
    console.log(`\n  ⚠ ${unmerged.map((t) => `#${t.number}`).join(", ")} no se unió: su trabajo se pierde.`);
  }
  const question = `\n¿Limpio ${chosen.length === 1 ? "este task" : `estos ${chosen.length} tasks`}?`;
  if (!(await confirm(question, unmerged.length === 0, opts))) {
    console.log("No se tocó nada.");
    return;
  }

  console.log("");
  for (const t of chosen) {
    if (t.worktree) {
      if (existsSync(t.worktree)) git("worktree", "remove", "--force", t.worktree);
      else git("worktree", "prune");
    }
    if (t.localSha) git("branch", "-D", t.branch);
    if (t.remote) git("push", "--quiet", "origin", "--delete", t.branch);
    console.log(`  ✓ #${t.number} ${t.slug} limpio`);
  }
}

// Sí/no. Si solo hay trabajo ya unido, Enter es "sí"; si algo se pierde, Enter es "no".
async function confirm(question: string, defaultYes: boolean, opts: Options): Promise<boolean> {
  if (opts.yes) return true;
  if (!process.stdin.isTTY) throw new NexaError("Necesito confirmación y no hay terminal. Usa --yes si es a propósito.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`${question} ${defaultYes ? "[S/n]" : "[s/N]"} `)).trim();
  rl.close();
  if (!answer) return defaultYes;
  return /^s(i|í)?$/i.test(answer);
}
