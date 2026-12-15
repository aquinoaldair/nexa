// `nexa task submit`: entregar el trabajo. Se corre dentro de la mesa de trabajo del task.
//
//   1. Control de calidad sin IA (task check). Si no pasa, no se molesta al inspector.
//   2. El inspector (rol reviewer) revisa contra el plano y llena un formulario.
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
import { run, tryRun } from "../exec.js";
import { renderPrompt } from "../prompts/render.js";
import { evaluateReview, type Evaluation, type Finding } from "../review/review.js";
import { checkSpec, type CheckResult } from "../spec/check.js";
import { manualChecks, parseSpec } from "../spec/parse.js";
import { parseTaskBranch } from "../tasks/checks.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { gitChanges, newChanges } from "../tasks/git.js";
import { dependencyNotice, usesDocker } from "../tasks/deps-notice.js";
import { prBody, prTitle } from "../tasks/pr.js";
import { checkTask, printLine, type CheckVerdict } from "./task-check.js";

const REVIEWER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_CORRECTIONS = 2; // si el formulario viene mal llenado, se le pide corregirlo hasta 2 veces

export type PassedEvaluation = Extract<Evaluation, { valid: true }>;

// Todo lo que hace falta saber de un task, a partir de su mesa de trabajo.
export interface TaskContext {
  root: string; // la mesa de trabajo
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
  if (!task) throw new NexaError(`La rama "${branch}" no es task/<n>-<nombre>. Entra a la mesa de trabajo del task.`);
  const specRel = join("specs", `${task.number}-${task.slug}`, "spec.md");
  if (!existsSync(join(root, specRel))) throw new NexaError(`No encuentro el plano del task en ${specRel}`);
  const config = loadConfig(root);
  const spec = checkSpec(readFileSync(join(root, specRel), "utf8"), { e2e: config.commands.e2e });
  if (!spec.ok) throw new NexaError(`El plano archivado no pasa check-spec. Revísalo con: nexa check-spec ${specRel}`);
  return { root, config, number: task.number, slug: task.slug, branch, specRel, spec };
}

export async function runTaskSubmit(): Promise<void> {
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. Corre esto dentro de la mesa de trabajo de un task.");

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
  console.log(`\n✓ PASA · commit ${check.sha.slice(0, 7)} revisado por el inspector`);

  console.log("\n3. Publicar");
  const prUrl = await publishWork(ctx, check, evaluation);
  console.log(`\n✓ ENTREGADO · ${prUrl}`);
  console.log(`  Revisa el PR y únelo tú cuando te convenza: al unirlo se cierra el issue #${ctx.number}.`);
}

export function reviewerLabel(ctx: TaskContext): string {
  return `Inspector (${roleLabel(ctx.config, "reviewer", "headless")})`;
}

// ---------- 2. El inspector ----------
// Devuelve un formulario bien llenado (con veredicto) o lanza un error si no se pudo.
export async function reviewWork(ctx: TaskContext, sha: string): Promise<PassedEvaluation> {
  const { root, config, specRel, spec } = ctx;

  // Lo que el inspector va a leer: los cambios respecto a la base, preparados por nexa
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
      archivo_plano: specRel,
      archivo_cambios: diffRel,
      archivo_revision: formRel,
      criterios: spec.criteria.join(", "),
      correcciones: attempt === 0 ? "" : correctionsBlock(formRel, problems),
    });
    console.log(attempt === 0 ? "  ▶ Revisando contra el plano..." : `  ▶ Corrigiendo el formulario (intento ${attempt + 1})...`);
    const started = Date.now();
    const r = await runAgent(config, "reviewer", prompt, { mode: "headless", cwd: root, timeoutMs: REVIEWER_TIMEOUT_MS });

    // ¿Tocó algo? Entonces su revisión no vale: el inspector solo mira.
    const touched = newChanges(before, gitChanges(root));
    if (touched.length) {
      throw new NexaError(
        `El inspector modificó archivos del proyecto, así que su revisión se anula:\n` +
          touched.map((l) => `    ${l}`).join("\n") +
          `\n  nexa no deshace nada por su cuenta: revisa esos cambios (git diff) y descártalos si no son tuyos.`,
      );
    }
    if (run("git", ["rev-parse", "HEAD"], { cwd: root }) !== beforeHead) {
      throw new NexaError("Hubo commits durante la revisión, así que se anula. Revisa el historial (git log) y vuelve a intentar.");
    }
    if (r.exitCode !== 0) {
      throw new NexaError(`El inspector terminó con error (código ${r.exitCode}):\n  ${r.stderr.trim().split("\n").slice(-5).join("\n  ")}`);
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

  throw new NexaError(`El inspector no llenó bien el formulario después de ${MAX_CORRECTIONS} correcciones. Vuelve a intentar.`);
}

// ---------- 3. Publicar ----------
// Sube exactamente el commit revisado y abre o actualiza el PR. Devuelve la URL del PR.
export async function publishWork(ctx: TaskContext, check: CheckVerdict, evaluation: PassedEvaluation): Promise<string> {
  const { root, config, branch, number, specRel, spec } = ctx;
  const sha = check.sha;
  const git = (...args: string[]) => run("git", args, { cwd: root });

  // Solo se publica lo que se revisó: si hubo commits después, hay que revisar de nuevo.
  const head = git("rev-parse", "HEAD");
  if (head !== sha) {
    throw new NexaError(`Hubo commits después de la revisión (revisado ${sha.slice(0, 7)}, ahora ${head.slice(0, 7)}). Vuelve a entregar.`);
  }

  // Subir exactamente ese commit. Sin --force: si GitHub tiene algo que tú no, nexa se detiene.
  try {
    run("git", ["push", "--quiet", "origin", `${sha}:refs/heads/${branch}`], { cwd: root });
  } catch (e) {
    throw new NexaError(
      `No pude subir la rama ${branch}. Si GitHub tiene commits que tú no tienes, tráelos (git pull), ` +
        `revisa y vuelve a entregar. nexa nunca usa --force.\n  ${(e as Error).message}`,
    );
  }
  console.log(`  ✓ Rama subida: ${branch} @ ${sha.slice(0, 7)}`);

  const repoUrl = (JSON.parse(run("gh", ["repo", "view", "--json", "url"], { cwd: root })) as { url: string }).url;
  const subjects = git("log", "--no-merges", "--format=%s", `origin/${config.base_branch}..${sha}`).split("\n").filter(Boolean);
  const title = prTitle(subjects, spec.title!);
  const manual = manualChecks(parseSpec(readFileSync(join(root, specRel), "utf8")));
  const changedFiles = git("diff", "--name-only", `origin/${config.base_branch}...${sha}`).split("\n").filter(Boolean);
  const deps = dependencyNotice(changedFiles, (f) => existsSync(join(root, f)), usesDocker(config.commands));
  const body = prBody({
    issue: number,
    specUrl: `${repoUrl}/blob/${branch}/${specRel}`,
    sha,
    review: evaluation,
    checks: check.checks,
    manualChecks: manual,
    dependencyNotice: deps,
  });

  // ¿Ya hay un PR abierto para esta rama? (pasa al volver a entregar después de corregir)
  const open = JSON.parse(
    tryRun("gh", ["pr", "list", "--head", branch, "--state", "open", "--json", "number,url"], { cwd: root }) ?? "[]",
  ) as { number: number; url: string }[];

  if (open.length) {
    // Con la API directa y no con `gh pr edit`: algunas versiones de gh fallan al editar
    // porque intentan leer "Projects (classic)", que GitHub ya retiró.
    run("gh", ["api", "-X", "PATCH", `repos/{owner}/{repo}/pulls/${open[0].number}`, "--input", "-"], {
      cwd: root,
      input: JSON.stringify({ title, body }),
    });
    console.log(`  ✓ PR #${open[0].number} actualizado con el nuevo reporte`);
    return open[0].url;
  }
  const url = run("gh", ["pr", "create", "--base", config.base_branch, "--head", branch, "--title", title, "--body-file", "-"], {
    cwd: root,
    input: body,
  });
  console.log(`  ✓ PR creado: ${title}`);
  return url;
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
  console.log(`\n${pad}Resumen del inspector: ${oneLine(e.review.resumen)}`);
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
