// `nexa task edit <nombre | número>`: cambiar la spec de un task sin empezar de cero.
//
//   1. entrevista   el entrevistador retoma la plática: lee lo acordado, te pregunta qué cambia y
//                   reescribe el resumen (con --sin-entrevista se salta: por ejemplo, si lo editaste a mano)
//   2. redactor    rehace la spec y check-spec la revisa, como en task new
//   3. según dónde esté el task:
//        borrador (nombre)            lo abre, como task new (con --no-open, no)
//        abierto (número), sin PR     commit de la spec nueva en su rama, push y el issue actualizado
//        abierto, con PR abierto      lo mismo; el siguiente task run ajusta el código y actualiza el PR
//        PR unido o cerrado           no se edita: te dice qué hacer
//
// En un task abierto la plática y el redactor trabajan dentro de su worktree: ven el código que ya se hizo.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { openForge } from "../forge/index.js";
import { run, tryRun } from "../exec.js";
import { renderPrompt } from "../prompts/render.js";
import { plannerBrowserRule } from "../spec/browser.js";
import { pickPr, parseWorktrees, taskBranches } from "../tasks/clean.js";
import { draftPaths, slugify, type DraftPaths } from "../tasks/drafts.js";
import { changesOutside, editBlocker } from "../tasks/edit.js";
import { issueBody } from "../tasks/names.js";
import { commanderLine } from "../commander/task.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { createTaskWorktree } from "../tasks/find-worktree.js";
import { divisionGuide, editClosing } from "../tasks/interview.js";
import { profileSection } from "../tasks/profile.js";
import { DIVISION_SECTION, divisionOf, setSection } from "../tasks/depends.js";
import { pullBase } from "../tasks/base.js";
import { hasParts, partsText } from "../tasks/parts.js";
import { runParts } from "./task-parts.js";
import { drawSpec, finishDraft, printPlan } from "./task-new.js";

interface Options {
  sinEntrevista?: boolean;
  open: boolean; // false con --no-open: un borrador se queda sin abrir
}

const NO_DIVISION =
  "Este task ya está abierto: no lo dividas. Si el cambio pide mucho más trabajo, propón dejarlo como un task nuevo.\n\n";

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

  pullBase(root, config.base_branch); // la plática y la spec leen tu carpeta
  if (!opts.sinEntrevista) {
    const partsBefore = partsText(draft);
    const changed = await editInterview(config, root, draft, divisionGuide(draft.rel.interview));
    if (!changed && partsText(draft) === partsBefore && existsSync(draft.spec)) {
      console.log("\nLa entrevista no cambió: la spec se queda como estaba.");
      return;
    }
  }

  if (hasParts(draft)) return runParts(config, root, draft, opts.open);
  const result = await drawSpec(config, root, draft);
  await finishDraft(draft, result, opts.open);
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
    const closed = openForge(root, config.forge).issueClosed(number);
    throw new NexaError(
      closed
        ? `El task #${number} ya terminó (su issue está cerrado y su rama ya no existe): lo que quieras cambiar ahora es un task nuevo (nexa task new).`
        : `No encuentro el task #${number}: no hay una rama task/${number}-… ni aquí ni en el remoto.`,
    );
  }

  const forge = openForge(root, config.forge);
  const { byBranch } = parseWorktrees(git("worktree", "list", "--porcelain"));
  const known = byBranch.get(task.branch);
  if (known && !existsSync(known)) {
    throw new NexaError(`El worktree del task #${number} ya no existe en ${known}. Quítalo de git con: git worktree prune`);
  }
  // Sin worktree (lo abrió alguien con profile: product): se crea desde su rama.
  const table = known ?? createTaskWorktree(root, number);

  // ¿Su PR sigue vivo?
  const pr = pickPr(forge.prs([task.branch]));
  const blocker = editBlocker(number, pr, forge.pr);
  if (blocker) throw new NexaError(blocker);

  // El worktree debe estar en orden: nexa va a hacer commit de la spec y nada más.
  const specsDir = join("specs", `${number}-${task.slug}`);
  const status = run("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: table }).split("\n").filter(Boolean);
  const stray = changesOutside(status, specsDir);
  if (stray.length) {
    throw new NexaError(`El worktree tiene cambios sin commit fuera de la spec. Haz commit o descártalos primero:\n  ${stray.join("\n  ")}`);
  }
  const behind = tryRun("git", ["rev-list", "--count", `HEAD..origin/${task.branch}`], { cwd: table });
  if (behind && Number(behind) > 0) {
    throw new NexaError(`El remoto tiene ${behind} commit(s) de ${task.branch} que tu worktree no tiene. Tráelos primero (git pull dentro del worktree).`);
  }

  const draft: DraftPaths = {
    slug: task.slug,
    dir: join(table, specsDir),
    interview: join(table, specsDir, "entrevista.md"),
    spec: join(table, specsDir, "spec.md"),
    rel: { dir: specsDir, interview: join(specsDir, "entrevista.md"), spec: join(specsDir, "spec.md") },
  };
  if (!existsSync(draft.interview)) throw new NexaError(`El task #${number} no tiene entrevista archivada en ${draft.rel.interview}.`);

  console.log(`Task #${number}: ${task.branch}${pr ? ` · ${forge.pr} #${pr.number} abierto` : ""}`);
  if (!opts.sinEntrevista) {
    const changed = await editInterview(config, table, draft);
    if (!changed && !changesIn(table, specsDir)) {
      console.log("\nLa entrevista no cambió: la spec se queda como estaba.");
      return;
    }
  }

  const result = await drawSpec(config, table, draft);
  printPlan(draft, result);
  if (!changesIn(table, specsDir)) {
    console.log("\nLa spec quedó igual que antes: no hay nada que subir.");
    return;
  }

  // Commit de la spec nueva, push (sin --force) y el issue con la spec nueva.
  run("git", ["add", specsDir], { cwd: table });
  run("git", ["commit", "--quiet", "-m", `docs(spec): spec del task #${number} actualizada`, "-m", result.title!], { cwd: table });
  try {
    run("git", ["push", "--quiet", "origin", `HEAD:refs/heads/${task.branch}`], { cwd: table });
  } catch (e) {
    throw new NexaError(
      `La spec nueva quedó en un commit de tu worktree, pero no pude subirlo. Revisa y súbelo con git push.\n  ${(e as Error).message}`,
    );
  }
  console.log(`\n  ✓ Spec nueva guardada en ${draft.rel.spec} y subido`);

  const specUrl = forge.fileUrl(forge.repoUrl(), task.branch, draft.rel.spec);
  // La línea de la tarea en commander se conserva: con ella nexa la encuentra para moverla de columna.
  const keep = commanderLine(forge.issueBody(number) ?? "");
  forge.editIssue(number, { title: result.title!, body: issueBody(readFileSync(draft.spec, "utf8"), specUrl, keep) });
  console.log(`  ✓ Issue #${number} actualizado con la spec nueva`);

  if (pr) {
    console.log(`\n  El ${forge.pr} #${pr.number} todavía tiene el trabajo hecho con la spec anterior.`);
    console.log(`  Siguiente: nexa task run ${number}   (el coder lo ajusta a la spec nueva y el ${forge.pr} se actualiza)`);
  } else {
    console.log(`\n  Siguiente: nexa task run ${number}`);
  }
}

// ¿Hay cambios sin commit dentro de la carpeta de la spec?
function changesIn(cwd: string, dir: string): boolean {
  return run("git", ["status", "--porcelain", "--untracked-files=all", "--", dir], { cwd }) !== "";
}

// La plática para cambiar lo acordado. Devuelve si el resumen cambió.
// division: cómo dividirlo, si todavía es un borrador; un task ya abierto no se divide.
async function editInterview(config: Config, cwd: string, draft: DraftPaths, division = NO_DIVISION): Promise<boolean> {
  const before = readFileSync(draft.interview, "utf8");
  const agent = config.roles.planner.agent;
  console.log(`\n▶ Volvemos a la entrevista con ${agent}.`);
  console.log("  1. Dile qué quieres cambiar; solo van a platicar de eso.");
  console.log('  2. Cuando diga "Listo, el resumen quedó actualizado en…", cierra la sesión (por ejemplo con /exit).');
  console.log("  Si cierras antes, lo acordado se queda como estaba.\n");

  const prompt = renderPrompt("planner-edit", {
    archivo_entrevista: draft.rel.interview,
    archivo_spec: draft.rel.spec,
    division,
    perfil: profileSection(config.profile),
    regla_navegador: plannerBrowserRule(config.commands.e2e),
    cierre: editClosing(draft.rel.interview),
  });
  await runAgent(config, "planner", prompt, { mode: "interactive", cwd });

  let after = existsSync(draft.interview) ? readFileSync(draft.interview, "utf8") : "";
  // Qué parte es de un trabajo dividido no se platica: si se perdió al reescribir el resumen, se repone.
  const part = divisionOf(before);
  if (part && after.trim() && !divisionOf(after)) {
    after = setSection(after, DIVISION_SECTION, part);
    writeFileSync(draft.interview, after);
  }
  if (!after.trim()) {
    writeFileSync(draft.interview, before); // nunca perder lo acordado
    throw new NexaError(`La entrevista dejó vacío ${draft.rel.interview}; lo dejé como estaba.`);
  }
  if (after !== before) console.log(`\n✓ Entrevista actualizada en ${draft.rel.interview}`);
  return after !== before;
}
