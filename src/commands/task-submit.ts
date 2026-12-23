// `nexa task submit`: entregar el trabajo. Se corre dentro del worktree del task.
//
//   1. Control de calidad sin IA (task check). Si no pasa, no se molesta al revisor.
//   2. El revisor (rol reviewer) revisa contra la spec y llena un formulario.
//      nexa revisa el formulario y calcula el veredicto: PASA o NO PASA.
//   3. Publicar: sube EXACTAMENTE el commit revisado y abre (o actualiza) el PR que cierra el issue.
//      nexa nunca une el PR ni usa --force: eso lo decides tú.
//
// Las piezas 2 y 3 (reviewWork, publishWork) también las usa `nexa task run`.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { roleLabel, runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import type { ResolvedConfig } from "../config/schema.js";
import { NexaError } from "../errors.js";
import { moveCommanderTask } from "../commander/task.js";
import { openForge, prLabel } from "../forge/index.js";
import type { Forge, ForgePr } from "../forge/types.js";
import { run } from "../exec.js";
import { renderPrompt } from "../prompts/render.js";
import { evaluateReview, type Evaluation, type Finding } from "../review/review.js";
import { checkSpec, type CheckResult } from "../spec/check.js";
import { captureRequests, manualChecks, parseSpec } from "../spec/parse.js";
import { parseTaskBranch } from "../tasks/checks.js";
import { pickPr } from "../tasks/clean.js";
import { editBlocker } from "../tasks/edit.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { gitChanges, newChanges } from "../tasks/git.js";
import { divisionOf, parseDependencies } from "../tasks/depends.js";
import { dependencyNotice, usesDocker } from "../tasks/deps-notice.js";
import { CAPTURES_DIR, readCaptures } from "../tasks/captures.js";
import { recordEvent } from "../tasks/history.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { rememberProject } from "../tasks/projects.js";
import { prBody, prTitle, type PrCaptures } from "../tasks/pr.js";
import { shellQuote } from "../project/coverage.js";
import { checkTask, printLine, type CheckVerdict } from "./task-check.js";

const REVIEWER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_CORRECTIONS = 2; // si el formulario viene mal llenado, se le pide corregirlo hasta 2 veces

export type PassedEvaluation = Extract<Evaluation, { valid: true }>;

// Todo lo que hace falta saber de un task, a partir de su worktree.
export interface TaskContext {
  root: string; // el worktree
  config: ResolvedConfig;
  number: number;
  slug: string;
  branch: string;
  specRel: string; // specs/<n>-<nombre>/spec.md
  spec: CheckResult;
}

export function taskContext(root: string): TaskContext {
  const branch = run("git", ["branch", "--show-current"], { cwd: root });
  const task = parseTaskBranch(branch);
  if (!task) throw new NexaError(`La rama "${branch}" no es task/<n>-<nombre>. Entra al worktree del task.`);
  const specRel = join("specs", `${task.number}-${task.slug}`, "spec.md");
  if (!existsSync(join(root, specRel))) throw new NexaError(`No encuentro la spec del task en ${specRel}`);
  const config = loadConfig(root);
  const spec = checkSpec(readFileSync(join(root, specRel), "utf8"), { e2e: config.commands.e2e });
  if (!spec.ok) throw new NexaError(`La spec archivada no pasa check-spec. Revísala con: nexa check-spec ${specRel}`);
  return { root, config, number: task.number, slug: task.slug, branch, specRel, spec };
}

export async function runTaskSubmit(): Promise<void> {
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. Corre esto dentro del worktree de un task.");
  ensurePrAlive(taskContext(root));

  console.log("1. Control de calidad (task check)");
  const check = checkTask(root, printLine);
  if (!check.ok) {
    process.exitCode = 1;
    console.log("\n✗ NO SE ENTREGA · el control de calidad no pasa. Arregla lo marcado con ✗ (puedes repetir con: nexa task check)");
    return;
  }
  const ctx = taskContext(root);

  console.log(`\n2. ${reviewerLabel(ctx)}`);
  const evaluation = await reviewWork(ctx, check.sha);
  printReview(evaluation);
  if (evaluation.verdict === "NO_PASA") {
    process.exitCode = 1;
    console.log(`\n✗ NO PASA · corrige lo marcado, haz commit y vuelve a correr: nexa task submit`);
    console.log(`  Formulario completo: ${join(NEXA_DIR, "review", `${check.sha}.json`)}`);
    return;
  }
  console.log(`\n✓ PASA · commit ${check.sha.slice(0, 7)} revisado por el revisor`);

  console.log("\n3. Publicar");
  const delivery = await publishWork(ctx, check, evaluation);
  const main = mainRepoRoot(root);
  rememberProject(main);
  recordEvent(main, { tipo: "submit", task: ctx.number, pr: delivery.url });
  console.log(`\n✓ ENTREGADO · ${delivery.url}`);
  delivery.notes.forEach((n) => console.log(`  · ${n}`));
  const pr = prLabel(ctx.root, ctx.config.forge);
  console.log(`  Revisa el ${pr} y únelo tú cuando te convenza: al unirlo se cierra el issue #${ctx.number}.`);
}

// Un task cuyo PR ya se unió o se cerró terminó: seguir abriría otro PR que nadie pidió. Devuelve el PR
// abierto que se va a actualizar, si hay.
export function ensurePrAlive(ctx: TaskContext): ForgePr | null {
  const forge = openForge(ctx.root, ctx.config.forge);
  const pr = pickPr(forge.prs([ctx.branch])) as ForgePr | null;
  const blocker = editBlocker(ctx.number, pr, forge.pr);
  if (blocker) throw new NexaError(blocker);
  return pr;
}

export function reviewerLabel(ctx: TaskContext): string {
  return `Revisor (${roleLabel(ctx.config, "reviewer", "headless")})`;
}

// ---------- 2. El revisor ----------
// Devuelve un formulario bien llenado (con veredicto) o lanza un error si no se pudo.
export async function reviewWork(ctx: TaskContext, sha: string): Promise<PassedEvaluation> {
  const { root, config, specRel, spec } = ctx;

  // Lo que el revisor va a leer: los cambios respecto a la base, preparados por nexa
  // (con la llave "write" la IA puede leer y escribir, pero no correr comandos como git diff).
  const reviewDirRel = join(NEXA_DIR, "review");
  mkdirSync(join(root, reviewDirRel), { recursive: true });
  const diffRel = join(reviewDirRel, `${sha}.diff`);
  const formRel = join(reviewDirRel, `${sha}.json`);
  writeFileSync(join(root, diffRel), run("git", ["diff", `origin/${config.base_branch}...HEAD`], { cwd: root }) + "\n");
  rmSync(join(root, formRel), { force: true }); // un formulario viejo de este mismo commit no cuenta

  const before = gitChanges(root);
  const beforeHead = run("git", ["rev-parse", "HEAD"], { cwd: root });
  let problems: string[] = [];

  for (let attempt = 0; attempt <= MAX_CORRECTIONS; attempt++) {
    const prompt = renderPrompt("reviewer", {
      archivo_spec: specRel,
      archivo_cambios: diffRel,
      archivo_revision: formRel,
      criterios: spec.criteria.join(", "),
      correcciones: attempt === 0 ? "" : correctionsBlock(formRel, problems),
    });
    console.log(attempt === 0 ? "  ▶ Revisando contra la spec..." : `  ▶ Corrigiendo el formulario (intento ${attempt + 1})...`);
    const started = Date.now();
    const r = await runAgent(config, "reviewer", prompt, { mode: "headless", cwd: root, timeoutMs: REVIEWER_TIMEOUT_MS });

    // ¿Tocó algo? Entonces su revisión no vale: el revisor solo mira.
    const touched = newChanges(before, gitChanges(root));
    if (touched.length) {
      throw new NexaError(
        `El revisor modificó archivos del proyecto, así que su revisión se anula:\n` +
          touched.map((l) => `    ${l}`).join("\n") +
          `\n  nexa no deshace nada por su cuenta: revisa esos cambios (git diff) y descártalos si no son tuyos.`,
      );
    }
    if (run("git", ["rev-parse", "HEAD"], { cwd: root }) !== beforeHead) {
      throw new NexaError("Hubo commits durante la revisión, así que se anula. Revisa el historial (git log) y vuelve a intentar.");
    }
    if (r.exitCode !== 0) {
      throw new NexaError(`El revisor terminó con error (código ${r.exitCode}):\n  ${r.stderr.trim().split("\n").slice(-5).join("\n  ")}`);
    }

    const formPath = join(root, formRel);
    const evaluation: Evaluation = existsSync(formPath)
      ? evaluateReview(readFileSync(formPath, "utf8"), spec.criteria)
      : { valid: false, problems: [`no escribiste el archivo ${formRel}`] };
    console.log(`    (${Math.round((Date.now() - started) / 1000)}s)`);
    if (evaluation.valid) return evaluation;
    problems = evaluation.problems;
    console.log("  ✗ Formulario mal llenado:");
    problems.forEach((p) => console.log(`      - ${p}`));
  }

  throw new NexaError(`El revisor no llenó bien el formulario después de ${MAX_CORRECTIONS} correcciones. Vuelve a intentar.`);
}

// ---------- 3. Publicar ----------
export interface Delivery {
  url: string;
  notes: string[]; // lo que conviene decir al terminar: si se actualizó, qué no se comprobó, qué te toca
}

// Sube exactamente el commit revisado y abre o actualiza el PR.
export async function publishWork(ctx: TaskContext, check: CheckVerdict, evaluation: PassedEvaluation): Promise<Delivery> {
  const { root, branch } = ctx;
  const sha = check.sha;
  const git = (...args: string[]) => run("git", args, { cwd: root });

  // Solo se publica lo que se revisó: si hubo commits después, hay que revisar de nuevo.
  const head = git("rev-parse", "HEAD");
  if (head !== sha) {
    throw new NexaError(`Hubo commits después de la revisión (revisado ${sha.slice(0, 7)}, ahora ${head.slice(0, 7)}). Vuelve a entregar.`);
  }

  const current = git("branch", "--show-current");
  if (current !== branch) {
    throw new NexaError(`La rama activa cambió durante la revisión (era ${branch}, ahora ${current || "ninguna"}). No subí nada: regresa a su rama y vuelve a entregar.`);
  }

  // Subir exactamente ese commit. Sin --force: si el remoto tiene algo que tú no, nexa se detiene.
  try {
    run("git", ["push", "--quiet", "origin", `${sha}:refs/heads/${branch}`], { cwd: root });
  } catch (e) {
    throw new NexaError(
      `No pude subir la rama ${branch}. Si el remoto tiene commits que tú no tienes, tráelos (git pull), ` +
        `revisa y vuelve a entregar. nexa nunca usa --force.\n  ${(e as Error).message}`,
    );
  }
  console.log(`  ✓ Rama subida: ${branch} @ ${sha.slice(0, 7)}`);

  try {
    return await publishPr(ctx, check, evaluation);
  } catch (e) {
    // El código ya pasó y está arriba: volver a correr el task pondría al coder a trabajar de nuevo.
    throw new NexaError(
      `El código ya está revisado y subido (${sha.slice(0, 7)}), pero no pude abrir o actualizar el ${prLabel(root, ctx.config.forge)}.\n` +
        `  ${(e as Error).message}\n` +
        `  No hace falta programarlo otra vez. Cuando se arregle, entrégalo con:\n    cd ${shellQuote(root)} && nexa task submit`,
    );
  }
}

async function publishPr(ctx: TaskContext, check: CheckVerdict, evaluation: PassedEvaluation): Promise<Delivery> {
  const { root, config, branch, number, specRel, spec } = ctx;
  const sha = check.sha;
  const git = (...args: string[]) => run("git", args, { cwd: root });
  const forge = openForge(root, config.forge);
  const repoUrl = forge.repoUrl();
  const subjects = git("log", "--no-merges", "--format=%s", `origin/${config.base_branch}..${sha}`).split("\n").filter(Boolean);
  const title = prTitle(subjects, spec.title!);
  const specText = readFileSync(join(root, specRel), "utf8");
  const parsedSpec = parseSpec(specText);
  const manual = manualChecks(parsedSpec);
  // Las capturas solo cuentan si la spec las pide y hay pruebas de navegador para tomarlas.
  const captures = captureRequests(parsedSpec).length && config.commands.e2e ? uploadCaptures(root, forge, sha) : undefined;
  const changedFiles = git("diff", "--name-only", `origin/${config.base_branch}...${sha}`).split("\n").filter(Boolean);
  const deps = dependencyNotice(changedFiles, (f) => existsSync(join(root, f)), usesDocker(config.commands), config.docker);
  const body = prBody({
    issue: number,
    specUrl: forge.fileUrl(repoUrl, branch, specRel),
    sha,
    review: evaluation,
    checks: check.checks,
    manualChecks: manual,
    dependencyNotice: deps,
    division: divisionOf(specText),
    dependsOn: parseDependencies(specText).deps.map((d) => d.text),
    captures,
  });

  const notes = deliveryNotes(check, manual.length, captures);

  // ¿Ya hay un PR abierto para esta rama? (pasa al volver a entregar después de corregir)
  const open = forge.prs([branch]).find((p) => p.state === "OPEN");

  // En commander (si el proyecto lo usa), la tarea pasa a Revisión; al abrir el PR, con su link.
  if (open) {
    forge.updatePr(open.number, title, body);
    console.log(`  ✓ ${forge.pr} #${open.number} actualizado con el nuevo reporte`);
    await moveCommanderTask(config.commander, forge, number, branch, "REVISION");
    return { url: open.url, notes: [`Se actualizó el ${forge.pr} #${open.number} que ya estaba abierto`, ...notes] };
  }
  const url = forge.createPr(config.base_branch, branch, title, body);
  console.log(`  ✓ ${forge.pr} creado: ${title}`);
  const shots = captures?.images.length ?? 0;
  const withShots = shots ? ` con ${shots} captura${shots === 1 ? "" : "s"}` : "";
  await moveCommanderTask(config.commander, forge, number, branch, "REVISION", `${forge.pr} abierto${withShots}: ${url}`);
  return { url, notes };
}

// Lo que "ENTREGADO" no dice por sí solo.
export function deliveryNotes(check: Pick<CheckVerdict, "checks">, manual: number, captures?: PrCaptures): string[] {
  const skipped = check.checks.filter((c) => c.skipped && c.ok).map((c) => c.name);
  const notes: string[] = [];
  if (skipped.length) notes.push(`No se comprobó: ${skipped.join(", ")} (sin configurar en .nexa.yml)`);
  if (captures && !captures.images.length) notes.push("La spec pedía capturas y no hay ninguna a la vista");
  else if (captures?.failed) notes.push(`${captures.failed} captura${captures.failed === 1 ? " no se pudo" : "s no se pudieron"} subir`);
  if (manual) notes.push(`Te toca revisar a mano ${manual} punto${manual === 1 ? "" : "s"}: están en la descripción`);
  return notes;
}

// Sube las capturas que dejó el coder. Si una falla, se avisa y se sigue: son para mirar, no bloquean el PR.
function uploadCaptures(root: string, forge: Forge, sha: string): PrCaptures {
  const set = readCaptures(root);
  for (const p of set.problems) console.log(`  ⚠ Capturas: ${p}`);
  const stale = set.commit && set.commit !== sha ? set.commit : null;
  if (!set.captures.length) {
    console.log("  ⚠ La spec pide capturas, pero el coder no dejó ninguna: el " + forge.pr + " lo dice.");
    return { images: [], stale };
  }
  const images: PrCaptures["images"] = [];
  let failed = 0;
  for (const c of set.captures) {
    let url: string | null;
    try {
      url = forge.uploadImage(c.path);
    } catch (e) {
      failed++;
      console.log(`  ⚠ No pude subir la captura ${c.file}: ${oneLine((e as Error).message).slice(0, 200)}`);
      continue;
    }
    if (url === null) {
      const reason = `${forge.name} no permite subir imágenes a un ${forge.pr} por su API`;
      console.log(`  · Capturas: ${reason}; quedan en ${join(root, CAPTURES_DIR)}`);
      return { images: [], stale, notUploaded: { count: set.captures.length, reason } };
    }
    images.push({ title: c.title, url });
  }
  if (images.length) console.log(`  ✓ ${images.length} captura${images.length === 1 ? "" : "s"} en el ${forge.pr}`);
  return { images, stale, failed };
}

export function printReview(e: PassedEvaluation, pad = "  ") {
  for (const c of e.review.criterios) {
    console.log(`${pad}${c.cumple ? "✓" : "✗"} ${c.id.padEnd(6)} ${oneLine(c.evidencia)}`);
  }
  const show = (label: string, list: Finding[]) => {
    if (!list.length) return;
    console.log(`\n${pad}${label}:`);
    for (const h of list) {
      const where = h.archivo ? `${h.archivo}${h.linea ? `:${h.linea}` : ""} · ` : "";
      console.log(`${pad}  - ${where}${oneLine(h.problema)}`);
      if (h.como_arreglar) console.log(`${pad}    → ${oneLine(h.como_arreglar)}`);
    }
  };
  show("Hallazgos que bloquean", e.blocking);
  show("Sugerencias (opcionales)", e.suggestions);
  console.log(`\n${pad}Resumen del revisor: ${oneLine(e.review.resumen)}`);
}

function correctionsBlock(formRel: string, problems: string[]): string {
  return (
    `\n## Correcciones pendientes\n\n` +
    `Tu formulario anterior en \`${formRel}\` tiene estos problemas. Reescribe el archivo completo corrigiéndolos:\n\n` +
    problems.map((p) => `- ${p}`).join("\n") +
    "\n"
  );
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
