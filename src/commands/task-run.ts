// `nexa task run <número>`: todo el ciclo con IA. nexa hace de jefe de obra:
//
//   por cada intento (máximo 5):
//     1. El coder programa en la mesa de trabajo (sesión nueva, llave "full", con límite de tiempo)
//     2. ¿Tocó el plano?            → se detiene en seco (el contrato solo lo cambias tú)
//     3. task check                → si no pasa, sus ✗ son las correcciones del siguiente intento
//     4. El inspector              → si NO PASA, sus hallazgos son las correcciones
//     5. PASA                      → publicar el PR y terminar
//
//   Si se agotan los intentos: se detiene sin PR y deja todo en la mesa para que tú decidas.
//
// Cada intento deja una línea en el historial (<repo>/.nexa/historial.jsonl); ver nexa task history.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appliedEffort, resolveRole, roleLabel, runAgent, type AgentResult } from "../agents/run.js";
import { findRepoRoot } from "../config/paths.js";
import { AgentError, NexaError } from "../errors.js";
import { prLabel } from "../forge/index.js";
import { coderDockerRule, expandDocker, type DockerRuntime } from "../project/docker-run.js";
import { acquireTaskServices, releaseTaskServices } from "../project/task-services.js";
import { renderPrompt } from "../prompts/render.js";
import { run } from "../exec.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { coderBrowserRule } from "../spec/browser.js";
import { feedbackFromCheck, feedbackFromReview, feedbackFromTimeout } from "../tasks/feedback.js";
import { nexaVersion, parseNumstat, recordAttempt, type AttemptEntry, type DiffStats } from "../tasks/history.js";
import { worksRoot } from "../tasks/names.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { runSetup, setupReason } from "../tasks/setup.js";
import { checkTask, printLine, PROJECT_CHECKS } from "./task-check.js";
import { printReview, publishWork, reviewerLabel, reviewWork, taskContext, type TaskContext } from "./task-submit.js";

export const MAX_ATTEMPTS = 5;

export async function runTaskRun(numberArg: string): Promise<void> {
  const number = Number(numberArg);
  if (!Number.isInteger(number) || number < 1) throw new NexaError(`"${numberArg}" no es un número de task. Ejemplo: nexa task run 3`);

  const root = findWorktree(number);
  const ctx = taskContext(root);
  const { config } = ctx;
  const minutes = config.limits.coder_minutes;
  const coder = resolveRole(config, "coder");
  const coderEffort = appliedEffort(coder, "headless");

  console.log(`Task #${number}: ${ctx.spec.title}`);
  console.log(`  Mesa:   ${root}`);
  console.log(`  Coder:  ${roleLabel(config, "coder", "headless")} (hasta ${minutes} min por intento, máximo ${MAX_ATTEMPTS} intentos)`);

  // Antes del primer intento: la mesa debe tener sus dependencias, o el coder no puede ni correr las pruebas.
  const setupCmd = config.commands.setup;
  const reason = setupCmd ? setupReason(root, setupCmd) : null;
  if (setupCmd && reason) {
    console.log(`\n  · Preparando la mesa (${reason}): ${setupCmd}`);
    const r = runSetup(root, setupCmd, config.docker);
    if (!r.ok) {
      throw new NexaError(`setup falló; el coder no puede trabajar en una mesa sin dependencias:\n  ${r.detail}\n  Arréglalo y corre nexa task setup dentro de la mesa.`);
    }
    console.log(`  ✓ Mesa lista (${r.detail})`);
  }

  // La foto del plano: si cambia, el coder tocó el contrato.
  const specPath = join(root, ctx.specRel);
  const specOriginal = readFileSync(specPath, "utf8");
  const logDir = join(root, NEXA_DIR, "run");
  mkdirSync(logDir, { recursive: true });

  // El historial: una línea por intento, en el repo principal para que sobreviva a la mesa.
  const historyRoot = mainRepoRoot(root);
  const runStarted = new Date().toISOString();
  const record = (
    attempt: number,
    resultado: AttemptEntry["resultado"],
    seg: AttemptEntry["seg"],
    extra: Partial<AttemptEntry> = {},
  ) =>
    recordAttempt(historyRoot, {
      v: 1,
      at: new Date().toISOString(),
      corrida: runStarted,
      nexa: nexaVersion(),
      task: number,
      titulo: ctx.spec.title!,
      intento: attempt,
      coder: { agente: coder.agentName, ...(coder.model ? { modelo: coder.model } : {}), ...(coderEffort ? { esfuerzo: coderEffort } : {}) },
      resultado,
      seg,
      cambio: diffStats(root, config.base_branch),
      ...extra,
    });

  // Si las pruebas hablan con servicios de Docker Compose (la base), el task usa su propia copia:
  // se levanta antes del coder (él también corre las pruebas) y se borra al terminar.
  const docker = acquireTaskServices(root, config.docker, String(number));
  try {
    let feedback = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      console.log(`\nIntento ${attempt}/${MAX_ATTEMPTS}`);
      const attemptStarted = Date.now();
      let coderSec = 0;
      let reviewSec: number | undefined;
      const seg = () => ({ coder: coderSec, ...(reviewSec !== undefined ? { revisor: reviewSec } : {}), total: secondsSince(attemptStarted) });
      try {
        // ---------- 1. El coder programa ----------
        const prompt = renderPrompt("coder", {
          numero: String(number),
          rama: ctx.branch,
          titulo: ctx.spec.title!,
          archivo_plano: ctx.specRel,
          comandos: commandsList(ctx, docker),
          regla_docker: coderDockerRule(docker),
          regla_navegador: coderBrowserRule(ctx.config.commands.e2e),
          correcciones: feedback,
        });
        console.log(`  ▶ Coder ${attempt === 1 ? "programando" : "corrigiendo"}...`);
        const started = Date.now();
        let r: AgentResult;
        try {
          r = await runAgent(config, "coder", prompt, { mode: "headless", cwd: root, timeoutMs: minutes * 60_000 });
        } catch (e) {
          if (e instanceof AgentError && /timeout/.test(e.message)) {
            console.log(`  ✗ Se acabó el tiempo (${minutes} min). Lo que tenga commit se conserva.`);
            coderSec = secondsSince(started);
            record(attempt, "tiempo", seg());
            feedback = feedbackFromTimeout(minutes);
            continue;
          }
          throw e;
        }
        coderSec = secondsSince(started);
        writeFileSync(join(logDir, `intento-${attempt}.log`), `# exit ${r.exitCode}\n\n${r.stdout}\n\n# stderr\n${r.stderr}`);
        console.log(`    (${formatDuration(Date.now() - started)})`);
        if (r.exitCode !== 0) {
          // Un error del propio agente (sin sesión, sin cuota...) no lo arregla otro intento.
          throw new NexaError(
            `El coder terminó con error (código ${r.exitCode}):\n  ${r.stderr.trim().split("\n").slice(-5).join("\n  ")}\n` +
              `  Salida completa: ${join(NEXA_DIR, "run", `intento-${attempt}.log`)}`,
          );
        }

        // ---------- 2. ¿Tocó el plano? ----------
        if (!existsSync(specPath) || readFileSync(specPath, "utf8") !== specOriginal) {
          throw new NexaError(
            `El coder modificó el plano (${ctx.specRel}). El contrato solo lo cambias tú, así que nexa se detiene.\n` +
              `  Revisa qué hizo con git diff y git log en ${root}, descarta ese cambio y vuelve a correr: nexa task run ${number}`,
          );
        }

        // ---------- 3. Control de calidad ----------
        console.log("  Control de calidad");
        const check = checkTask(root, (c) => printLine(c, "    "));
        if (!check.ok) {
          record(attempt, "falla_check", seg(), { checks_fallidos: check.checks.filter((c) => !c.ok && !c.skipped).map((c) => c.name) });
          feedback = feedbackFromCheck(check.checks);
          continue;
        }

        // ---------- 4. El inspector ----------
        console.log(`  ${reviewerLabel(ctx)}`);
        const reviewStarted = Date.now();
        const evaluation = await reviewWork(ctx, check.sha);
        reviewSec = secondsSince(reviewStarted);
        const reviewFacts = {
          criterios_fallidos: evaluation.failedCriteria.map((c) => c.id),
          hallazgos_bloquean: evaluation.blocking.length,
          sugerencias: evaluation.suggestions.length,
        };
        printReview(evaluation, "    ");
        if (evaluation.verdict === "NO_PASA") {
          console.log("    ✗ NO PASA");
          record(attempt, "no_pasa", seg(), reviewFacts);
          feedback = feedbackFromReview(evaluation);
          continue;
        }
        console.log(`    ✓ PASA · commit ${check.sha.slice(0, 7)}`);

        // ---------- 5. Publicar ----------
        console.log("  Publicar");
        const prUrl = await publishWork(ctx, check, evaluation);
        record(attempt, "entregado", seg(), { ...reviewFacts, pr: prUrl });
        console.log(`\n✓ ENTREGADO en ${attempt} intento${attempt === 1 ? "" : "s"} · ${prUrl}`);
        console.log(`  Revisa el ${prLabel(root, ctx.config.forge)} y únelo tú cuando te convenza: al unirlo se cierra el issue #${number}.`);
        return;
      } catch (e) {
        // Algo detuvo la corrida: queda en el historial con su motivo, y el error sigue su camino.
        record(attempt, "error", seg(), { detalle: firstLine(e) });
        throw e;
      }
    }

    // ---------- Se agotaron los intentos ----------
    const reportRel = join(NEXA_DIR, "run", "ultimo-reporte.md");
    writeFileSync(join(root, reportRel), feedback);
    process.exitCode = 1;
    console.log(`\n✗ Se agotaron los ${MAX_ATTEMPTS} intentos sin pasar. No se abrió ${prLabel(root, ctx.config.forge)}.`);
    console.log(`  El trabajo quedó en: ${root}`);
    console.log(`  Lo último que falló: ${reportRel}`);
    console.log("  Puedes corregirlo a mano y entregar con nexa task submit, o ajustar el plano si pedía algo imposible.");
  } finally {
    releaseTaskServices(root, config.docker, String(number));
  }
}

// La mesa del task: <repo>-tasks/<n>-<nombre>/. Funciona desde el repo o desde cualquier mesa.
function findWorktree(number: number): string {
  const here = findRepoRoot();
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  // --git-common-dir apunta al .git del repo principal, aunque estés dentro de una mesa.
  const mainRoot = mainRepoRoot(here);
  const dir = worksRoot(mainRoot);
  const entry = existsSync(dir) ? readdirSync(dir).find((d) => d.startsWith(`${number}-`)) : undefined;
  if (!entry) throw new NexaError(`No encuentro la mesa de trabajo del task #${number} en ${dir}. ¿Lo abriste con nexa task open?`);
  return join(dir, entry);
}

// Los comandos tal como corren (con {docker} ya cambiado por el docker run), para que el coder los copie.
function commandsList(ctx: TaskContext, docker: DockerRuntime | undefined): string {
  const real = (cmd: string) => {
    try {
      return expandDocker(cmd, docker);
    } catch {
      return cmd;
    }
  };
  const cmds = PROJECT_CHECKS.filter((k) => ctx.config.commands[k]).map((k) => `   - ${k}: \`${real(ctx.config.commands[k]!)}\``);
  return cmds.length ? cmds.join("\n") : "   (este proyecto no tiene comandos configurados en .nexa.yml)";
}

// El tamaño del cambio contra la base, sin contar el plano. Si git no puede decirlo, se omite.
function diffStats(root: string, baseBranch: string): DiffStats | undefined {
  try {
    return parseNumstat(run("git", ["diff", "--numstat", `origin/${baseBranch}...HEAD`, "--", ".", ":(exclude)specs"], { cwd: root }));
  } catch {
    return undefined;
  }
}

function secondsSince(ms: number): number {
  return Math.round((Date.now() - ms) / 1000);
}

// El motivo en una línea. Si la primera termina en ":", la causa viene en la siguiente.
function firstLine(e: unknown): string {
  const lines = (e instanceof Error ? e.message : String(e)).split("\n").map((l) => l.trim()).filter(Boolean);
  const head = lines[0] ?? "error";
  return (head.endsWith(":") && lines[1] ? `${head} ${lines[1]}` : head).slice(0, 160);
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
