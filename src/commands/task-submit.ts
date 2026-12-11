// `nexa task submit`: entregar el trabajo. Se corre dentro de la mesa de trabajo del task.
//
//   1. Control de calidad sin IA (task check). Si no pasa, no se molesta al inspector.
//   2. El inspector (rol reviewer) revisa contra el plano y llena un formulario.
//      nexa revisa el formulario y calcula el veredicto: PASA o NO PASA.
//   3. Publicar: sube EXACTAMENTE el commit revisado y abre (o actualiza) el PR que cierra el issue.
//      nexa nunca une el PR ni usa --force: eso lo decides tú.
//
// El inspector solo mira: nexa le prepara los cambios en un archivo (no necesita correr comandos)
// y compara el git status antes y después. Si tocó algún archivo, la revisión se anula.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { renderPrompt } from "../prompts/render.js";
import { evaluateReview, type Evaluation, type Finding } from "../review/review.js";
import { checkSpec } from "../spec/check.js";
import { parseTaskBranch } from "../tasks/checks.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { prBody, prTitle } from "../tasks/pr.js";
import { gitChanges, newChanges } from "../tasks/git.js";
import { checkTask, printLine } from "./task-check.js";

const REVIEWER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_CORRECTIONS = 2; // si el formulario viene mal llenado, se le pide corregirlo hasta 2 veces

export async function runTaskSubmit(): Promise<void> {
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. Corre esto dentro de la mesa de trabajo de un task.");

  // ---------- 1. Control de calidad sin IA ----------
  console.log("1. Control de calidad (task check)");
  const check = checkTask(root, printLine);
  if (!check.ok) {
    process.exitCode = 1;
    console.log("\n✗ NO SE ENTREGA · el control de calidad no pasa. Arregla lo marcado con ✗ (puedes repetir con: nexa task check)");
    return;
  }
  const sha = check.sha;
  const task = parseTaskBranch(run("git", ["branch", "--show-current"], { cwd: root }))!;

  // ---------- 2. El inspector ----------
  const config = loadConfig(root);
  const reviewer = config.roles.reviewer;
  console.log(`\n2. Inspector (${reviewer.agent}${reviewer.model ? ` · ${reviewer.model}` : ""})`);

  const specRel = join("specs", `${task.number}-${task.slug}`, "spec.md");
  if (!existsSync(join(root, specRel))) throw new NexaError(`No encuentro el plano del task en ${specRel}`);
  const spec = checkSpec(readFileSync(join(root, specRel), "utf8"));
  if (!spec.ok) throw new NexaError(`El plano archivado no pasa el inspector de planos. Revísalo con: nexa check-spec ${specRel}`);

  // Lo que el inspector va a leer: los cambios respecto a la base, preparados por nexa.
  const reviewDirRel = join(NEXA_DIR, "review");
  mkdirSync(join(root, reviewDirRel), { recursive: true });
  const diffRel = join(reviewDirRel, `${sha}.diff`);
  const formRel = join(reviewDirRel, `${sha}.json`);
  const base = `origin/${config.base_branch}`;
  writeFileSync(join(root, diffRel), run("git", ["diff", `${base}...HEAD`], { cwd: root }) + "\n");
  rmSync(join(root, formRel), { force: true }); // un formulario viejo de este mismo commit no cuenta

  const before = gitChanges(root);
  let problems: string[] = [];
  let evaluation: Evaluation | null = null;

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
    if (r.exitCode !== 0) {
      throw new NexaError(`El inspector terminó con error (código ${r.exitCode}):\n  ${r.stderr.trim().split("\n").slice(-5).join("\n  ")}`);
    }

    const formPath = join(root, formRel);
    evaluation = existsSync(formPath)
      ? evaluateReview(readFileSync(formPath, "utf8"), spec.criteria)
      : { valid: false, problems: [`no escribiste el archivo ${formRel}`] };
    console.log(`    (${Math.round((Date.now() - started) / 1000)}s)`);
    if (evaluation.valid) break;
    problems = evaluation.problems;
    console.log("  ✗ Formulario mal llenado:");
    problems.forEach((p) => console.log(`      - ${p}`));
  }

  if (!evaluation || !evaluation.valid) {
    throw new NexaError(`El inspector no llenó bien el formulario después de ${MAX_CORRECTIONS} correcciones. Vuelve a intentar: nexa task submit`);
  }

  printReview(evaluation);
  if (evaluation.verdict === "NO_PASA") {
    process.exitCode = 1;
    console.log(`\n✗ NO PASA · corrige lo marcado, haz commit y vuelve a correr: nexa task submit`);
    console.log(`  Formulario completo: ${formRel}`);
    return;
  }

  console.log(`\n✓ PASA · commit ${sha.slice(0, 7)} revisado por el inspector`);

  // ---------- 3. Publicar ----------
  console.log("\n3. Publicar");
  const git = (...args: string[]) => run("git", args, { cwd: root });
  const branch = `task/${task.number}-${task.slug}`;

  // Solo se publica lo que se revisó: si hubo commits durante la revisión, hay que revisar de nuevo.
  const head = git("rev-parse", "HEAD");
  if (head !== sha) {
    throw new NexaError(`Hubo commits durante la revisión (revisado ${sha.slice(0, 7)}, ahora ${head.slice(0, 7)}). Vuelve a correr: nexa task submit`);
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
  const subjects = git("log", "--no-merges", "--format=%s", `${base}..${sha}`).split("\n").filter(Boolean);
  const title = prTitle(subjects, spec.title!);
  const body = prBody({
    issue: task.number,
    specUrl: `${repoUrl}/blob/${branch}/${specRel}`,
    sha,
    review: evaluation,
    checks: check.checks,
  });

  // ¿Ya hay un PR abierto para esta rama? (pasa al volver a entregar después de corregir)
  const open = JSON.parse(
    tryRun("gh", ["pr", "list", "--head", branch, "--state", "open", "--json", "number,url"], { cwd: root }) ?? "[]",
  ) as { number: number; url: string }[];

  let prUrl: string;
  if (open.length) {
    // Con la API directa y no con `gh pr edit`: algunas versiones de gh fallan al editar
    // porque intentan leer "Projects (classic)", que GitHub ya retiró.
    run("gh", ["api", "-X", "PATCH", `repos/{owner}/{repo}/pulls/${open[0].number}`, "--input", "-"], {
      cwd: root,
      input: JSON.stringify({ title, body }),
    });
    prUrl = open[0].url;
    console.log(`  ✓ PR #${open[0].number} actualizado con el nuevo reporte`);
  } else {
    prUrl = run("gh", ["pr", "create", "--base", config.base_branch, "--head", branch, "--title", title, "--body-file", "-"], {
      cwd: root,
      input: body,
    });
    console.log(`  ✓ PR creado: ${title}`);
  }

  console.log(`\n✓ ENTREGADO · ${prUrl}`);
  console.log(`  Revisa el PR y únelo tú cuando te convenza: al unirlo se cierra el issue #${task.number}.`);
}

function printReview(e: Extract<Evaluation, { valid: true }>) {
  for (const c of e.review.criterios) {
    console.log(`  ${c.cumple ? "✓" : "✗"} ${c.id.padEnd(6)} ${oneLine(c.evidencia)}`);
  }
  const show = (label: string, list: Finding[]) => {
    if (!list.length) return;
    console.log(`\n  ${label}:`);
    for (const h of list) {
      const where = h.archivo ? `${h.archivo}${h.linea ? `:${h.linea}` : ""} · ` : "";
      console.log(`    - ${where}${oneLine(h.problema)}`);
      if (h.como_arreglar) console.log(`      → ${oneLine(h.como_arreglar)}`);
    }
  };
  show("Hallazgos que bloquean", e.blocking);
  show("Sugerencias (opcionales)", e.suggestions);
  console.log(`\n  Resumen del inspector: ${oneLine(e.review.resumen)}`);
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
