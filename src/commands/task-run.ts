// `nexa task run <número>`: todo el ciclo con IA, coordinado por nexa:
//
//   antes de empezar: ¿ya se unió lo que este task necesita? y traer lo último de la rama base
//
//   por cada intento (máximo 5):
//     1. El coder programa en el worktree (sesión nueva, llave "full", con límite de tiempo)
//     2. ¿Tocó la spec?            → se detiene en seco (el contrato solo lo cambias tú)
//     3. task check                → si no pasa, sus ✗ son las correcciones del siguiente intento
//     4. El revisor                → si NO PASA, sus hallazgos son las correcciones
//     5. PASA                      → publicar el PR y terminar
//
//   Si se agotan los intentos: se detiene sin PR y deja todo en el worktree para que tú decidas.
//
// Cada intento deja una línea en el historial (<repo>/.nexa/historial.jsonl); ver nexa task history.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appliedEffort, resolveRole, roleLabel, runAgent, type AgentResult } from "../agents/run.js";
import { findRepoRoot } from "../config/paths.js";
import { AgentError, NexaError } from "../errors.js";
import { moveCommanderTask } from "../commander/task.js";
import { openForge, prLabel } from "../forge/index.js";
import { coderDockerRule, expandDocker, type DockerRuntime } from "../project/docker-run.js";
import { acquireTaskServices, releaseTaskServices } from "../project/task-services.js";
import { renderPrompt } from "../prompts/render.js";
import { run } from "../exec.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { coderBrowserRule, coderCapturesRule } from "../spec/browser.js";
import { captureRequests, parseSpec } from "../spec/parse.js";
import { markCaptures, resetCaptures } from "../tasks/captures.js";
import { feedbackFromCheck, feedbackFromLeftovers, feedbackFromReview, feedbackFromTimeout } from "../tasks/feedback.js";
import { firstLine, INTERRUPTED, nexaVersion, parseNumstat, recordAttempt, recordEvent, type AttemptEntry, type DiffStats } from "../tasks/history.js";
import { branchProblem, ensureWorktree, mainRoot, taskNumber } from "../tasks/find-worktree.js";
import { checkLeftovers, noteLeftovers } from "../tasks/leftovers.js";
import { updateWorktree } from "../tasks/base.js";
import { dependencyProblem, HOW_TO_WRITE, parseDependencies } from "../tasks/depends.js";
import { lockTask } from "../tasks/lock.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { rememberProject } from "../tasks/projects.js";
import { runSetup, setupReason } from "../tasks/setup.js";
import { checkTask, printLine, PROJECT_CHECKS } from "./task-check.js";
import { ensurePrAlive, printReview, publishWork, reviewerLabel, reviewWork, taskContext, type TaskContext } from "./task-submit.js";

export const MAX_ATTEMPTS = 5;

// En qué va la corrida, para anotar en el historial las que no llegan a dejar un intento.
interface Progress {
  started: string; // cuándo empezó: identifica la corrida
  step: string; // si algo la detiene antes del primer intento, este es el motivo
  attempt: number; // 0: todavía no empieza
  recorded: boolean; // su final ya está en el historial
}

export async function runTaskRun(numberArg: string): Promise<void> {
  const number = taskNumber(numberArg, "nexa task run 3");
  const main = mainRoot();
  rememberProject(main);
  const progress: Progress = { started: new Date().toISOString(), step: "ya se estaba ejecutando", attempt: 0, recorded: false };
  const stopped = (motivo: string, detalle?: string) => {
    if (progress.recorded) return;
    progress.recorded = true;
    recordEvent(main, { tipo: "detenida", corrida: progress.started, task: number, motivo, intento: progress.attempt, ...(detalle ? { detalle } : {}) });
  };
  try {
    await runAlone(main, number, progress, () => stopped(INTERRUPTED));
  } catch (e) {
    stopped(progress.step, firstLine(e));
    throw e;
  }
}

async function runAlone(main: string, number: number, progress: Progress, interrupted: () => void): Promise<void> {
  // Una corrida por task: dos coders en el mismo worktree se pisarían.
  const unlock = lockTask(main, number);
  // Lo que hay que dejar en orden pase lo que pase: también con Ctrl+C o si se cierra la terminal.
  let closing: (() => void) | null = () => {};
  const close = () => {
    const last = closing;
    closing = null;
    try {
      last?.();
    } finally {
      unlock();
    }
  };
  // En el siguiente turno: antes, quien tenga algo corriendo (el agente, los servicios) lo apaga.
  const onSignal = () => void setImmediate(() => process.exit(130));
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  // Si nexa sale desde aquí sin terminar la corrida, es que la cortaron.
  const onExit = () => {
    try {
      interrupted();
    } finally {
      close();
    }
  };
  process.on("exit", onExit);
  for (const s of signals) process.on(s, onSignal);
  try {
    await runLocked(number, progress, (fn) => (closing = fn));
  } finally {
    process.off("exit", onExit);
    for (const s of signals) process.off(s, onSignal);
    close();
  }
}

async function runLocked(number: number, progress: Progress, onClose: (fn: () => void) => void): Promise<void> {
  progress.step = "el worktree o su rama";
  // Si lo abrió alguien con profile: product, todavía no tiene worktree: se crea aquí, desde su rama.
  const root = ensureWorktree(number);
  progress.step = "la spec o la configuración";
  let ctx = taskContext(root);
  progress.step = "el PR ya terminó, o no se pudo consultar";
  // ¿El task sigue vivo? Con su PR unido o cerrado, correrlo abriría otro que nadie pidió.
  const openPr = ensurePrAlive(ctx);
  // ¿Ya está en la rama base lo que este task necesita? Se pregunta una vez; nexa no se queda esperando.
  progress.step = "depende de otro PR que falta unir";
  ensureDependencies(ctx);
  // Antes de tocar nada: lo que no tiene commit, ¿es tuyo o lo dejó el coder en una corrida anterior?
  progress.step = "cambios sin commit";
  const leftovers = checkLeftovers(root, number);
  onClose(() => noteLeftovers(root)); // desde aquí, lo que quede sin commit lo dejó esta corrida
  // Programar sobre lo último de la rama base, no sobre lo que había al abrir el task.
  progress.step = "no se pudo traer lo último de la rama base";
  console.log(`Task #${number}: ${ctx.spec.title}`);
  const toMerge = updateWorktree(root, ctx.branch, ctx.config.base_branch);
  ctx = taskContext(root); // pudo cambiar la configuración o la spec
  progress.step = "setup falló";
  const { config } = ctx;
  const minutes = config.limits.coder_minutes;
  const coder = resolveRole(config, "coder");
  const coderEffort = appliedEffort(coder, "headless");

  console.log(`  Worktree: ${root}`);
  console.log(`  Coder:    ${roleLabel(config, "coder", "headless")} (hasta ${minutes} min por intento, máximo ${MAX_ATTEMPTS} intentos)`);
  if (openPr) console.log(`  · Ya tiene el ${prLabel(root, config.forge)} #${openPr.number} abierto: la entrega lo actualiza`);
  if (leftovers.length) {
    console.log(`  · Retomo ${leftovers.length} archivo${leftovers.length === 1 ? "" : "s"} sin commit que dejó el coder en la corrida anterior`);
  }
  // En commander (si el proyecto lo usa), la tarea pasa a En progreso.
  if (config.commander) await moveCommanderTask(config.commander, openForge(root, config.forge), number, ctx.branch, "EN_PROGRESO");

  // Antes del primer intento: el worktree debe tener sus dependencias, o el coder no puede ni correr las pruebas.
  const setupCmd = config.commands.setup;
  const reason = setupCmd ? setupReason(root, setupCmd) : null;
  if (setupCmd && reason) {
    console.log(`\n  · Preparando el worktree (${reason}): ${setupCmd}`);
    const r = runSetup(root, setupCmd, config.docker);
    if (!r.ok) {
      throw new NexaError(`setup falló; el coder no puede trabajar en un worktree sin dependencias:\n  ${r.detail}\n  Arréglalo y corre nexa task setup dentro del worktree.`);
    }
    console.log(`  ✓ Worktree listo (${r.detail})`);
  }

  // La foto de la spec: si cambia, el coder tocó el contrato.
  const specPath = join(root, ctx.specRel);
  const specOriginal = readFileSync(specPath, "utf8");
  // Lo que el coder no puede hacer: cambiar de rama o tocar la spec. nexa se detiene en el acto.
  const stopIfOutOfBounds = () => {
    const moved = branchProblem(run("git", ["branch", "--show-current"], { cwd: root }), number);
    if (moved) throw new NexaError(`El coder cambió de rama, así que nexa se detiene sin publicar nada.\n  ${root} ${moved}`);
    if (!existsSync(specPath) || readFileSync(specPath, "utf8") !== specOriginal) {
      throw new NexaError(
        `El coder modificó la spec (${ctx.specRel}). El contrato solo lo cambias tú, así que nexa se detiene.\n` +
          `  Revisa qué hizo con git diff y git log en ${root}, descarta ese cambio y vuelve a correr: nexa task run ${number}`,
      );
    }
  };
  // Capturas para el PR: solo si la spec las pide y hay pruebas de navegador con qué tomarlas.
  const wantsCaptures = captureRequests(parseSpec(specOriginal)).length > 0 && Boolean(config.commands.e2e);
  const logDir = join(root, NEXA_DIR, "run");
  mkdirSync(logDir, { recursive: true });

  // El historial: una línea por intento, en el repo principal para que sobreviva al worktree.
  const historyRoot = mainRepoRoot(root);
  const record = (
    attempt: number,
    resultado: AttemptEntry["resultado"],
    seg: AttemptEntry["seg"],
    extra: Partial<AttemptEntry> = {},
  ) => {
    progress.recorded = resultado === "entregado" || resultado === "error" || attempt === MAX_ATTEMPTS;
    recordAttempt(historyRoot, {
      v: 1,
      at: new Date().toISOString(),
      corrida: progress.started,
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
  };

  // Si las pruebas hablan con servicios de Docker Compose (la base), el task usa su propia copia:
  // se levanta antes del coder (él también corre las pruebas) y se borra al terminar.
  progress.step = "los servicios de Docker";
  const docker = acquireTaskServices(root, config.docker, String(number));
  try {
    let feedback = [leftovers.length ? feedbackFromLeftovers(leftovers) : "", toMerge ?? ""].filter(Boolean).join("\n");
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      console.log(`\nIntento ${attempt}/${MAX_ATTEMPTS}`);
      progress.attempt = attempt;
      const attemptStarted = Date.now();
      let coderSec = 0;
      let reviewSec: number | undefined;
      const seg = () => ({ coder: coderSec, ...(reviewSec !== undefined ? { revisor: reviewSec } : {}), total: secondsSince(attemptStarted) });
      try {
        // ---------- 1. El coder programa ----------
        // Las capturas de un intento anterior ya no valen: el coder las vuelve a tomar al final de este.
        const captures = coderCapturesRule(wantsCaptures, config.commands.e2e, wantsCaptures ? resetCaptures(root) : "");
        const prompt = renderPrompt("coder", {
          numero: String(number),
          rama: ctx.branch,
          titulo: ctx.spec.title!,
          archivo_spec: ctx.specRel,
          comandos: commandsList(ctx, docker),
          regla_docker: coderDockerRule(docker),
          regla_navegador: coderBrowserRule(ctx.config.commands.e2e),
          regla_capturas: captures.rule,
          excepcion_capturas: captures.exception,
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
            stopIfOutOfBounds(); // antes de darle otro intento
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

        // ---------- 2. ¿Sigue en su rama? ¿Tocó la spec? ----------
        stopIfOutOfBounds();
        if (wantsCaptures) {
          const shots = markCaptures(root, run("git", ["rev-parse", "HEAD"], { cwd: root }));
          console.log(
            shots
              ? `    📸 ${shots} captura${shots === 1 ? "" : "s"} para el ${prLabel(root, config.forge)}`
              : `    ⚠ La spec pide capturas y el coder no dejó ninguna (el ${prLabel(root, config.forge)} lo dirá)`,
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

        // ---------- 4. El revisor ----------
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
        const delivery = await publishWork(ctx, check, evaluation);
        record(attempt, "entregado", seg(), { ...reviewFacts, pr: delivery.url });
        console.log(`\n✓ ENTREGADO en ${attempt} intento${attempt === 1 ? "" : "s"} · ${delivery.url}`);
        delivery.notes.forEach((n) => console.log(`  · ${n}`));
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
    console.log("  Puedes corregirlo a mano y entregar con nexa task submit, o ajustar la spec si pedía algo imposible.");
  } finally {
    releaseTaskServices(root, config.docker, String(number));
  }
}

function ensureDependencies(ctx: TaskContext): void {
  const { deps, problems } = parseDependencies(readFileSync(join(ctx.root, ctx.specRel), "utf8"));
  if (problems.length) {
    throw new NexaError(`No entiendo de qué depende el task #${ctx.number}: "${problems[0]}". No empecé.\n  ${HOW_TO_WRITE}, en "Depende de" de ${ctx.specRel}.`);
  }
  if (!deps.length) return;
  const forge = openForge(ctx.root, ctx.config.forge);
  const missing = deps.flatMap((d) => {
    try {
      return dependencyProblem(forge, ctx.config.base_branch, d) ?? [];
    } catch (e) {
      return `${d.text}: no pude comprobar si ya se unió (¿existe?). ${(e as Error).message.replace(/\s+/g, " ").slice(0, 200)}`;
    }
  });
  if (missing.length) {
    throw new NexaError(
      `El task #${ctx.number} necesita algo que todavía no está en ${ctx.config.base_branch}. No empecé:\n` +
        `${missing.map((m) => `    ⛔ ${m}`).join("\n")}\n` +
        `  Cuando esté unido, vuelve a correr: nexa task run ${ctx.number}`,
    );
  }
  console.log(`✓ Lo que necesita ya está en ${ctx.config.base_branch}: ${deps.map((d) => d.text).join("; ")}`);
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

// El tamaño del cambio contra la base, sin contar la spec. Si git no puede decirlo, se omite.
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

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
