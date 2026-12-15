// `nexa task edit <nombre | número>`: cambiar el plano de un task sin empezar de cero.
//
//   1. entrevista   el entrevistador retoma la plática: lee lo acordado, te pregunta qué cambia y
//                   reescribe el resumen (con --sin-entrevista se salta: por ejemplo, si lo editaste a mano)
//   2. dibujante    rehace el plano y check-spec lo revisa, como en task new
//   3. según dónde esté el task:
//        borrador (nombre)            pregunta si lo abres, como task new
//        abierto (número), sin PR     commit del plano nuevo en su rama, push y el issue actualizado
//        abierto, con PR abierto      lo mismo; el siguiente task run ajusta el código y actualiza el PR
//        PR unido o cerrado           no se edita: te dice qué hacer
//
// En un task abierto la plática y el dibujante trabajan dentro de su mesa: ven el código que ya se hizo.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { renderPrompt } from "../prompts/render.js";
import { plannerBrowserRule } from "../spec/browser.js";
import { pickPr, parseWorktrees, taskBranches, type TaskPr } from "../tasks/clean.js";
import { draftPaths, slugify, type DraftPaths } from "../tasks/drafts.js";
import { changesOutside, editBlocker } from "../tasks/edit.js";
import { issueBody } from "../tasks/names.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { drawSpec, offerOpen, printSummary } from "./task-new.js";

interface Options {
  sinEntrevista?: boolean;
  open?: boolean;
}

type Config = ReturnType<typeof loadConfig>;

export async function runTaskEdit(target: string, opts: Options): Promise<void> {
  const here = findRepoRoot();
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  const root = mainRepoRoot(here);
  const config = loadConfig(root);
  if (/^\d+$/.test(target.trim())) return editOpenTask(config, root, Number(target), opts);
  return editDraft(config, root, slugify(target), opts);
}

// ---------- Un borrador que todavía no se abre ----------
async function editDraft(config: Config, root: string, slug: string, opts: Options): Promise<void> {
  const draft = draftPaths(root, slug);
  if (!existsSync(draft.interview)) {
    const opened = taskBranches(run("git", ["branch", "--all", "--format=%(refname:short)"], { cwd: root }).split("\n")).find(
      (t) => t.slug === slug,
    );
    throw new NexaError(
      opened
        ? `"${slug}" ya es el task #${opened.number}. Para editarlo usa su número: nexa task edit ${opened.number}`
        : `No existe el borrador ${draft.rel.dir}/ (ni su entrevista). Para empezar uno: nexa task new "<idea>" --slug ${slug}`,
    );
  }

  if (!opts.sinEntrevista) {
    const changed = await editInterview(config, root, draft);
    if (!changed && existsSync(draft.spec)) {
      console.log("\nLa entrevista no cambió: el plano se queda como estaba.");
      return;
    }
  }

  const result = await drawSpec(config, root, draft);
  printSummary(draft, result);
  await offerOpen(draft, result, opts.open);
}

// ---------- Un task ya abierto (por número) ----------
async function editOpenTask(config: Config, root: string, number: number, opts: Options): Promise<void> {
  const git = (...args: string[]) => run("git", args, { cwd: root });
  git("fetch", "--quiet", "--prune", "origin");

  const all = [
    ...git("for-each-ref", "--format=%(refname:short)", "refs/heads/task/").split("\n"),
    ...git("for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/task/").split("\n"),
  ].filter(Boolean);
  const task = taskBranches(all).find((t) => t.number === number);
  if (!task) {
    // Sin rama: o nunca existió, o ya terminó y se limpió. El issue lo dice.
    const issue = tryRun("gh", ["issue", "view", String(number), "--json", "state", "-q", ".state"], { cwd: root });
    throw new NexaError(
      issue === "CLOSED"
        ? `El task #${number} ya terminó (su issue está cerrado y su rama ya no existe): lo que quieras cambiar ahora es un task nuevo (nexa task new).`
        : `No encuentro el task #${number}: no hay una rama task/${number}-… ni aquí ni en GitHub.`,
    );
  }

  const { byBranch } = parseWorktrees(git("worktree", "list", "--porcelain"));
  const table = byBranch.get(task.branch);
  if (!table || !existsSync(table)) {
    throw new NexaError(`No encuentro la mesa de trabajo del task #${number} (rama ${task.branch}). Sin la mesa no puedo editarlo.`);
  }

  // ¿Su PR sigue vivo?
  const prs = JSON.parse(
    run("gh", ["pr", "list", "--head", task.branch, "--state", "all", "--json", "number,state,headRefOid"], { cwd: root }),
  ) as { number: number; state: TaskPr["state"]; headRefOid: string }[];
  const pr = pickPr(prs.map((p) => ({ number: p.number, state: p.state, headSha: p.headRefOid })));
  const blocker = editBlocker(number, pr);
  if (blocker) throw new NexaError(blocker);

  // La mesa debe estar en orden: nexa va a hacer commit del plano y nada más.
  const specsDir = join("specs", `${number}-${task.slug}`);
  const status = run("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: table }).split("\n").filter(Boolean);
  const stray = changesOutside(status, specsDir);
  if (stray.length) {
    throw new NexaError(`La mesa tiene cambios sin commit fuera del plano. Haz commit o descártalos primero:\n  ${stray.join("\n  ")}`);
  }
  const behind = tryRun("git", ["rev-list", "--count", `HEAD..origin/${task.branch}`], { cwd: table });
  if (behind && Number(behind) > 0) {
    throw new NexaError(`GitHub tiene ${behind} commit(s) de ${task.branch} que tu mesa no tiene. Tráelos primero (git pull dentro de la mesa).`);
  }

  const draft: DraftPaths = {
    slug: task.slug,
    dir: join(table, specsDir),
    interview: join(table, specsDir, "entrevista.md"),
    spec: join(table, specsDir, "spec.md"),
    rel: { dir: specsDir, interview: join(specsDir, "entrevista.md"), spec: join(specsDir, "spec.md") },
  };
  if (!existsSync(draft.interview)) throw new NexaError(`El task #${number} no tiene entrevista archivada en ${draft.rel.interview}.`);

  console.log(`Task #${number}: ${task.branch}${pr ? ` · PR #${pr.number} abierto` : ""}`);
  if (!opts.sinEntrevista) {
    const changed = await editInterview(config, table, draft);
    if (!changed && !changesIn(table, specsDir)) {
      console.log("\nLa entrevista no cambió: el plano se queda como estaba.");
      return;
    }
  }

  const result = await drawSpec(config, table, draft);
  printSummary(draft, result, { footer: false });
  if (!changesIn(table, specsDir)) {
    console.log("\nEl plano quedó igual que antes: no hay nada que subir.");
    return;
  }

  // Commit del plano nuevo, push (sin --force) y el issue con el plano nuevo.
  run("git", ["add", specsDir], { cwd: table });
  run("git", ["commit", "--quiet", "-m", `docs(spec): plano del task #${number} actualizado`, "-m", result.title!], { cwd: table });
  try {
    run("git", ["push", "--quiet", "origin", `HEAD:refs/heads/${task.branch}`], { cwd: table });
  } catch (e) {
    throw new NexaError(
      `El plano nuevo quedó en un commit de tu mesa, pero no pude subirlo. Revisa y súbelo con git push.\n  ${(e as Error).message}`,
    );
  }
  console.log(`\n  ✓ Plano nuevo guardado en ${draft.rel.spec} y subido`);

  const repoUrl = run("gh", ["repo", "view", "--json", "url", "-q", ".url"], { cwd: root });
  const specUrl = `${repoUrl}/blob/${task.branch}/${draft.rel.spec}`;
  run("gh", ["issue", "edit", String(number), "--title", result.title!, "--body-file", "-"], {
    cwd: root,
    input: issueBody(readFileSync(draft.spec, "utf8"), specUrl),
  });
  console.log(`  ✓ Issue #${number} actualizado con el plano nuevo`);

  if (pr) {
    console.log(`\n  El PR #${pr.number} todavía tiene el trabajo hecho con el plano anterior.`);
    console.log(`  Siguiente: nexa task run ${number}   (el coder lo ajusta al plano nuevo y el PR se actualiza)`);
  } else {
    console.log(`\n  Siguiente: nexa task run ${number}`);
  }
}

// ¿Hay cambios sin commit dentro de la carpeta del plano?
function changesIn(cwd: string, dir: string): boolean {
  return run("git", ["status", "--porcelain", "--untracked-files=all", "--", dir], { cwd }) !== "";
}

// La plática para cambiar lo acordado. Devuelve si el resumen cambió.
async function editInterview(config: Config, cwd: string, draft: DraftPaths): Promise<boolean> {
  const before = readFileSync(draft.interview, "utf8");
  const agent = config.roles.planner.agent;
  console.log(`\n▶ Volvemos a la entrevista con ${agent}.`);
  console.log("  1. Dile qué quieres cambiar; solo van a platicar de eso.");
  console.log('  2. Cuando diga "Listo, el resumen quedó actualizado en…", cierra la sesión (por ejemplo con /exit).');
  console.log("  Si cierras antes, lo acordado se queda como estaba.\n");

  const prompt = renderPrompt("planner-edit", {
    archivo_entrevista: draft.rel.interview,
    archivo_plano: draft.rel.spec,
    regla_navegador: plannerBrowserRule(config.commands.e2e),
  });
  await runAgent(config, "planner", prompt, { mode: "interactive", cwd });

  const after = existsSync(draft.interview) ? readFileSync(draft.interview, "utf8") : "";
  if (!after.trim()) {
    writeFileSync(draft.interview, before); // nunca perder lo acordado
    throw new NexaError(`La entrevista dejó vacío ${draft.rel.interview}; lo dejé como estaba.`);
  }
  if (after !== before) console.log(`\n✓ Entrevista actualizada en ${draft.rel.interview}`);
  return after !== before;
}
