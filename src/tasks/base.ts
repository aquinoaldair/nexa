// Traer lo último de la rama base antes de trabajar: que nadie planee ni programe sobre código viejo.
//
//   pullBase         tu carpeta, antes de la entrevista. Solo avanza (fast-forward) si estás en la rama
//                    base; nunca toca tus cambios ni otra rama. Si no se puede, avisa y sigue.
//   updateWorktree   el worktree del task, antes de programar. Une la base a su rama. Si no se puede bajar,
//                    no empieza. Si choca, no deja una unión a medias: se lo pide al coder.

import { spawnSync } from "node:child_process";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { parseMergeTreeConflicts } from "./checks.js";

const commits = (n: number) => `${n} commit${n === 1 ? "" : "s"}`;
const count = (cwd: string, range: string) => Number(tryRun("git", ["rev-list", "--count", range], { cwd }) ?? 0);

// Devuelve true si tu carpeta cambió.
export function pullBase(root: string, base: string): boolean {
  const remote = `origin/${base}`;
  if (tryRun("git", ["fetch", "--quiet", "origin", base], { cwd: root }) === null) {
    console.log(`⚠ No pude bajar lo último de ${remote}: sigo con el código que hay en tu carpeta, que puede ser viejo.`);
    return false;
  }
  const behind = count(root, `HEAD..${remote}`);
  if (!behind) return false;
  const branch = tryRun("git", ["branch", "--show-current"], { cwd: root });
  const readIt = `Para leer la versión al día de un archivo: git show ${remote}:<archivo>`;
  if (branch !== base) {
    console.log(`⚠ Tu carpeta está en ${branch ? `la rama ${branch}` : "un commit suelto"}, ${commits(behind)} atrás de ${remote}. No la toqué. ${readIt}`);
    return false;
  }
  if (tryRun("git", ["merge", "--quiet", "--ff-only", remote], { cwd: root }) === null) {
    console.log(`⚠ Tu carpeta está ${commits(behind)} atrás de ${remote} y no los pude bajar por tus cambios o commits locales. No la toqué. ${readIt}`);
    return false;
  }
  console.log(`✓ Bajé ${commits(behind)} de ${remote} a tu carpeta`);
  return true;
}

// Devuelve lo que el coder tiene que resolver, o null si el worktree quedó al día.
export function updateWorktree(root: string, branch: string, base: string): string | null {
  const git = (...args: string[]) => run("git", args, { cwd: root });
  const remote = `origin/${base}`;
  try {
    git("fetch", "--quiet", "origin");
  } catch (e) {
    throw new NexaError(`No pude bajar los últimos cambios de ${remote}, así que no empecé.\n  ${(e as Error).message}`);
  }

  // Lo que otra persona haya subido a la rama de este task (por ejemplo, la spec editada en otra máquina).
  const own = `origin/${branch}`;
  const missing = count(root, `HEAD..${own}`);
  if (missing) {
    if (count(root, `${own}..HEAD`)) {
      throw new NexaError(
        `La rama ${branch} tiene ${commits(missing)} en el remoto que tu worktree no tiene, y tu worktree tiene otros que no están ahí. No empecé.\n` +
          `  Júntalos con git pull en ${root} y vuelve a correr.`,
      );
    }
    try {
      git("merge", "--quiet", "--ff-only", own);
    } catch (e) {
      throw new NexaError(`No pude bajar ${commits(missing)} de ${own} por los cambios sin commit de ${root}. No empecé.\n  ${(e as Error).message}`);
    }
    console.log(`  ✓ Bajé ${commits(missing)} de ${own}`);
  }

  const behind = count(root, `HEAD..${remote}`);
  if (!behind) {
    console.log(`  ✓ Ya tiene lo último de ${remote}`);
    return null;
  }
  const trial = spawnSync("git", ["merge-tree", "--write-tree", "--name-only", remote, "HEAD"], { cwd: root, encoding: "utf8" });
  if (trial.status === 1) {
    const files = parseMergeTreeConflicts(trial.stdout);
    console.log(`  · Hay ${commits(behind)} nuevos en ${remote} que chocan con este task: los une el coder (${files.join(", ")})`);
    return pending(remote, `Chocan en:\n\n${files.map((f) => `- \`${f}\``).join("\n")}\n\nConserva lo que hace ${remote} y lo que pide la spec.`);
  }
  if (tryRun("git", ["merge", "--quiet", "--no-edit", "-m", `chore: traer lo último de ${base}`, remote], { cwd: root }) === null) {
    if (tryRun("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: root })) tryRun("git", ["merge", "--abort"], { cwd: root });
    console.log(`  · Hay ${commits(behind)} nuevos en ${remote} que no pude unir: los une el coder`);
    return pending(remote, "nexa no pudo unirlos solo. Si hay cambios sin commit, termínalos y haz commit antes de unir.");
  }
  console.log(`  ✓ Traje ${commits(behind)} de ${remote}`);
  return null;
}

function pending(remote: string, detail: string): string {
  return `## Antes que nada: une ${remote}\n\nLa rama base avanzó y esta rama todavía no tiene esos cambios. Únelos con \`git merge ${remote}\`, resuelve y haz commit. ${detail}\n`;
}
