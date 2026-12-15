// `nexa task open <nombre>`: el plano aprobado se hace oficial en GitHub.
//
//   A. Revisar TODO lo que puede fallar, sin tocar nada  (si algo está mal, no queda nada a medias)
//   B. Crear el issue                                    (el primer cambio en GitHub: de aquí sale el número)
//   C. Mesa de trabajo: rama + worktree desde origin/<base>
//   D. Archivar el plano en specs/<n>-<nombre>/, commit y push
//   E. Poner en el issue el link al plano archivado
//   F. Tirar el borrador: ya es oficial
//   G. Preparar la mesa con commands.setup (si está configurado)
//
// setup va al final a propósito: si falla, el task ya es oficial y no hay que deshacer nada en
// GitHub; solo arreglas lo que falló y corres `nexa task setup` dentro de la mesa.
// No usa IA: todo es git, gh y código de nexa.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { checkSpec } from "../spec/check.js";
import { draftPaths, NEXA_DIR } from "../tasks/drafts.js";
import { issueBody, issueNumberFromUrl, taskNames, worksRoot } from "../tasks/names.js";
import { runSetup } from "../tasks/setup.js";

const ok = (msg: string) => console.log(`  ✓ ${msg}`);

export function runTaskOpen(slug: string): void {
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
      `No existe el plano ${draft.rel.spec}.\n` +
        (available.length ? `  Borradores disponibles: ${available.join(", ")}` : "  No hay borradores: crea uno con nexa task new"),
    );
  }
  const specText = readFileSync(draft.spec, "utf8");
  const check = checkSpec(specText, { e2e: config.commands.e2e });
  if (!check.ok) {
    throw new NexaError(`check-spec rechaza el plano (${check.errors.length} errores). Revísalo con: nexa check-spec ${draft.rel.spec}`);
  }
  ok(`Plano aprobado por check-spec: ${check.title}`);

  // ¿El repo está en GitHub? (gh lo sabe por el remoto "origin")
  const repoJson = tryRun("gh", ["repo", "view", "--json", "nameWithOwner,url"], { cwd: root });
  if (!repoJson) throw new NexaError("Este repo no está en GitHub (o gh no tiene acceso). Súbelo con: gh repo create --source . --push");
  const repo = JSON.parse(repoJson) as { nameWithOwner: string; url: string };
  ok(`Repo en GitHub: ${repo.nameWithOwner}`);

  // La rama base, recién traída de GitHub: la mesa del task parte de ahí, no de tu carpeta.
  run("git", ["fetch", "--quiet", "origin", base], { cwd: root });
  ok(`Base actualizada: origin/${base}`);

  // ¿Este borrador ya se abrió antes? Buscamos cualquier rama task/<n>-<nombre> o su mesa.
  const existing = tryRun("git", ["branch", "--all", "--list", `*task/*-${slug}`], { cwd: root });
  if (existing) throw new NexaError(`Ya existe una rama para este task:\n  ${existing}`);
  const tableTaken = existsSync(worksRoot(root)) && readdirSync(worksRoot(root)).some((d) => d.endsWith(`-${slug}`));
  if (tableTaken) throw new NexaError(`Ya existe una mesa de trabajo para "${slug}" en ${worksRoot(root)}`);
  ok("No hay otro task con ese nombre");

  // ---------- B. Crear el issue ----------
  const issueUrl = run("gh", ["issue", "create", "--title", check.title!, "--body-file", "-"], {
    cwd: root,
    input: issueBody(specText),
  });
  const number = issueNumberFromUrl(issueUrl);
  const names = taskNames(root, number, slug);
  ok(`Issue #${number} creado: ${issueUrl}`);

  // Desde aquí ya existe algo en GitHub. Si algo falla, decimos exactamente qué quedó hecho.
  try {
    // ---------- C. Mesa de trabajo ----------
    mkdirSync(worksRoot(root), { recursive: true });
    run("git", ["worktree", "add", "--quiet", "-b", names.branch, names.worktree, `origin/${base}`], { cwd: root });
    ok(`Mesa de trabajo: ${names.worktree} (rama ${names.branch})`);

    // ---------- D. Archivar el plano ----------
    const target = join(names.worktree, names.specsDir);
    mkdirSync(target, { recursive: true });
    copyFileSync(draft.spec, join(target, "spec.md"));
    if (existsSync(draft.interview)) copyFileSync(draft.interview, join(target, "entrevista.md"));
    run("git", ["add", names.specsDir], { cwd: names.worktree });
    // Conventional Commits: encabezado corto "tipo(scope): descripción"; el título completo va en el cuerpo.
    run("git", ["commit", "--quiet", "-m", `docs(spec): plano del task #${number}`, "-m", check.title!], {
      cwd: names.worktree,
    });
    run("git", ["push", "--quiet", "-u", "origin", names.branch], { cwd: names.worktree });
    ok(`Plano archivado en ${names.specsDir}/ y subido`);

    // ---------- E. Link al plano en el issue ----------
    const specUrl = `${repo.url}/blob/${names.branch}/${names.specsDir}/spec.md`;
    run("gh", ["issue", "edit", String(number), "--body-file", "-"], { cwd: root, input: issueBody(specText, specUrl) });
    ok("Issue actualizado con el link al plano");
  } catch (e) {
    throw new NexaError(
      `${(e as Error).message}\n\n` +
        `  ⚠ El issue #${number} YA existe en GitHub, pero el task quedó a medias.\n` +
        `  Para deshacerlo y volver a intentar:\n` +
        `    gh issue close ${number} --reason "not planned"\n` +
        `    git worktree remove --force ${names.worktree}   (si se creó)\n` +
        `    git branch -D ${names.branch}                    (si se creó)`,
    );
  }

  // ---------- F. Tirar el borrador ----------
  rmSync(draft.dir, { recursive: true, force: true });
  ok("Borrador eliminado (ya es oficial)");

  // ---------- G. Preparar la mesa ----------
  const setupCmd = config.commands.setup;
  let setupFailed = false;
  if (setupCmd) {
    console.log(`  · Preparando la mesa: ${setupCmd}`);
    const r = runSetup(names.worktree, setupCmd);
    setupFailed = !r.ok;
    console.log(r.ok ? `  ✓ Mesa lista (${r.detail})` : `  ✗ ${r.detail}`);
  }

  console.log(`\n✓ Task #${number} abierto: ${check.title}`);
  console.log(`  Issue: ${issueUrl}`);
  console.log(`  Mesa:  ${names.worktree}`);
  if (setupFailed) {
    console.log(`\n⚠ La mesa no quedó lista: setup falló.`);
    console.log(`  Arregla lo que falló y, dentro de la mesa, corre: nexa task setup`);
    console.log(`  Después: nexa task run ${number}`);
    process.exitCode = 1;
    return;
  }
  console.log(`  Siguiente: nexa task run ${number}   (la IA programa, nexa revisa y abre el PR)`);
}

function listDrafts(root: string): string[] {
  const dir = join(root, NEXA_DIR, "drafts");
  return existsSync(dir) ? readdirSync(dir) : [];
}
