// `nexa task open <nombre>`: abre el task de una spec aprobada en la forja (GitHub o GitLab).
//
//   A. Revisar TODO lo que puede fallar, sin tocar nada  (si algo está mal, no queda nada a medias)
//   B. Crear el issue                                    (el primer cambio en GitHub: de aquí sale el número)
//   C. Rama y worktree desde origin/<base>
//   D. Archivar la spec en specs/<n>-<nombre>/, commit y push
//   E. Poner en el issue el link a la spec archivada (antes, si el proyecto usa commander, crear su tarea)
//   F. Tirar el borrador: el task ya está abierto
//   G. Preparar el worktree con commands.setup (si está configurado)
//
// setup va al final a propósito: si falla, el task ya está abierto y no hay que deshacer nada en
// GitHub; solo arreglas lo que falló y corres `nexa task setup` dentro del worktree.
//
// Con `profile: product` (quien no programa) no hay worktree ni setup: C y D se vuelven un commit
// hecho sin checkout que se sube a la rama del task. El worktree lo crea task run en la máquina de
// quien programa.
// No usa IA: todo es git, la CLI de la forja (gh o glab) y código de nexa.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { openCommanderTask } from "../commander/task.js";
import { checkSpec } from "../spec/check.js";
import { parseSpec } from "../spec/parse.js";
import { nexaVersion } from "../tasks/history.js";
import { draftPaths, NEXA_DIR, type DraftPaths } from "../tasks/drafts.js";
import { openForge } from "../forge/index.js";
import { issueBody, taskNames, worksRoot, type TaskNames } from "../tasks/names.js";
import { commitFiles } from "../tasks/remote-commit.js";
import { runSetup } from "../tasks/setup.js";

const ok = (msg: string) => console.log(`  ✓ ${msg}`);

// Devuelve el número del task abierto.
export async function runTaskOpen(slug: string): Promise<number> {
  // ---------- A. Revisar todo antes de tocar GitHub ----------
  console.log("Revisando antes de empezar...");
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git.");
  const config = loadConfig();
  const base = config.base_branch;

  const draft = draftPaths(root, slug);
  if (!existsSync(draft.spec)) {
    const available = listDrafts(root);
    throw new NexaError(
      `No existe la spec ${draft.rel.spec}.\n` +
        (available.length ? `  Borradores disponibles: ${available.join(", ")}` : "  No hay borradores: crea uno con nexa task new"),
    );
  }
  const specText = readFileSync(draft.spec, "utf8");
  const check = checkSpec(specText, { e2e: config.commands.e2e });
  if (!check.ok) {
    throw new NexaError(`check-spec rechaza la spec (${check.errors.length} errores). Revísala con: nexa check-spec ${draft.rel.spec}`);
  }
  ok(`Spec aprobada por check-spec: ${check.title}`);

  // ¿Dónde viven los issues y los PRs, y nexa tiene acceso? (GitHub o GitLab, por el remoto origin)
  const forge = openForge(root, config.forge);
  const repoUrl = forge.repoUrl();
  ok(`Repo en ${forge.name}: ${repoUrl}`);

  // La rama base, recién traída del remoto: el worktree del task parte de ahí, no de tu carpeta.
  run("git", ["fetch", "--quiet", "origin", base], { cwd: root });
  ok(`Base actualizada: origin/${base}`);

  // ¿Este borrador ya se abrió antes? Buscamos cualquier rama task/<n>-<nombre> o su worktree.
  const existing = tryRun("git", ["branch", "--all", "--list", `*task/*-${slug}`], { cwd: root });
  if (existing) throw new NexaError(`Ya existe una rama para este task:\n  ${existing}`);
  const tableTaken = existsSync(worksRoot(root)) && readdirSync(worksRoot(root)).some((d) => d.endsWith(`-${slug}`));
  if (tableTaken) throw new NexaError(`Ya existe un worktree para "${slug}" en ${worksRoot(root)}`);
  ok("No hay otro task con ese nombre");

  // ---------- B. Crear el issue ----------
  const { number, url: issueUrl } = forge.createIssue(check.title!, issueBody(specText));
  const names = taskNames(root, number, slug);
  ok(`Issue #${number} creado: ${issueUrl}`);

  // Desde aquí ya existe algo en la forja. Si algo falla, decimos exactamente qué quedó hecho.
  const product = config.profile === "product";
  // Conventional Commits: encabezado corto "tipo(scope): descripción"; el título completo va en el cuerpo.
  const commitMessage = [`docs(spec): spec del task #${number}`, check.title!];
  try {
    if (product) archiveWithoutWorktree(root, base, names, draft, commitMessage);
    else archiveInWorktree(root, base, names, draft, commitMessage);

    // ---------- La tarea en commander, si el proyecto la pide (nunca lanza) ----------
    const commanderNote = config.commander
      ? await openCommanderTask(config.commander, parseSpec(specText), issueUrl, names.branch, nexaVersion())
      : null;

    // ---------- E. Link a la spec en el issue ----------
    const specUrl = forge.fileUrl(repoUrl, names.branch, `${names.specsDir}/spec.md`);
    forge.editIssue(number, { body: issueBody(specText, specUrl, commanderNote) });
    ok("Issue actualizado con el link a la spec");
  } catch (e) {
    throw new NexaError(
      `${(e as Error).message}\n\n` +
        `  ⚠ El issue #${number} YA existe en ${forge.name}, pero el task quedó a medias.\n` +
        `  Para deshacerlo y volver a intentar:\n` +
        `    ${forge.closeIssueHint(number)}\n` +
        (product
          ? `    git push origin --delete ${names.branch}   (si se subió)`
          : `    git worktree remove --force ${names.worktree}   (si se creó)\n` +
            `    git branch -D ${names.branch}                    (si se creó)`),
    );
  }

  // ---------- F. Tirar el borrador ----------
  rmSync(draft.dir, { recursive: true, force: true });
  ok("Borrador eliminado (el task ya está abierto)");

  if (product) {
    console.log(`\n✓ Task #${number} abierto: ${check.title}`);
    console.log(`  Issue: ${issueUrl}`);
    console.log(`  Rama:  ${names.branch}, con la spec (el worktree se crea en la máquina de quien lo programe)`);
    console.log(`  Siguiente: quien programa lo corre con nexa task run ${number}`);
    return number;
  }

  // ---------- G. Preparar el worktree ----------
  const setupCmd = config.commands.setup;
  let setupFailed = false;
  if (setupCmd) {
    console.log(`  · Preparando el worktree: ${setupCmd}`);
    const r = runSetup(names.worktree, setupCmd, config.docker);
    setupFailed = !r.ok;
    console.log(r.ok ? `  ✓ Worktree listo (${r.detail})` : `  ✗ ${r.detail}`);
  }

  console.log(`\n✓ Task #${number} abierto: ${check.title}`);
  console.log(`  Issue:    ${issueUrl}`);
  console.log(`  Worktree: ${names.worktree}`);
  if (setupFailed) {
    console.log(`\n⚠ El worktree no quedó listo: setup falló.`);
    console.log(`  Arregla lo que falló y, dentro del worktree, corre: nexa task setup`);
    console.log(`  Después: nexa task run ${number}`);
    process.exitCode = 1;
    return number;
  }
  console.log(`  Siguiente: nexa task run ${number}   (la IA programa, nexa revisa y abre el PR)`);
  return number;
}

// ---------- C y D: rama, worktree y la spec archivada en un commit ----------
function archiveInWorktree(root: string, base: string, names: TaskNames, draft: DraftPaths, message: string[]): void {
  mkdirSync(worksRoot(root), { recursive: true });
  run("git", ["worktree", "add", "--quiet", "-b", names.branch, names.worktree, `origin/${base}`], { cwd: root });
  ok(`Worktree: ${names.worktree} (rama ${names.branch})`);

  const target = join(names.worktree, names.specsDir);
  mkdirSync(target, { recursive: true });
  copyFileSync(draft.spec, join(target, "spec.md"));
  if (existsSync(draft.interview)) copyFileSync(draft.interview, join(target, "entrevista.md"));
  run("git", ["add", names.specsDir], { cwd: names.worktree });
  run("git", ["commit", "--quiet", ...message.flatMap((m) => ["-m", m])], { cwd: names.worktree });
  run("git", ["push", "--quiet", "-u", "origin", names.branch], { cwd: names.worktree });
  ok(`Spec archivada en ${names.specsDir}/ y subida`);
}

// ---------- C y D con profile: product: la spec va directo a la rama, sin worktree ----------
function archiveWithoutWorktree(root: string, base: string, names: TaskNames, draft: DraftPaths, message: string[]): void {
  const files = [{ path: `${names.specsDir}/spec.md`, source: draft.spec }];
  if (existsSync(draft.interview)) files.push({ path: `${names.specsDir}/entrevista.md`, source: draft.interview });
  const sha = commitFiles(root, `origin/${base}`, files, message);
  run("git", ["push", "--quiet", "origin", `${sha}:refs/heads/${names.branch}`], { cwd: root });
  ok(`Spec archivada en ${names.specsDir}/ y subida a la rama ${names.branch}`);
}

function listDrafts(root: string): string[] {
  const dir = join(root, NEXA_DIR, "drafts");
  return existsSync(dir) ? readdirSync(dir) : [];
}
