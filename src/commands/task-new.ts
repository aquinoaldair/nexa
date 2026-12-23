// `nexa task new "<idea>"`: de una idea a una spec aprobada por check-spec.
//
//   0. al día       baja lo último de la rama base a tu carpeta, si se puede sin tocar tu trabajo
//   1. borrador     .nexa/drafts/<slug>/  (y .nexa/ en .gitignore)
//   2. entrevista   planner, INTERACTIVO: platica contigo y escribe entrevista.md
//   3. redactor    spec_writer, HEADLESS: lee la entrevista y escribe spec.md
//   4. formato      check-spec; si rechaza, el redactor corrige (máx. MAX_CORRECTIONS veces)
//      contenido    otra IA (reviewer) compara la entrevista con la spec; si falta o contradice algo, el
//                   redactor lo corrige (máx. MAX_FIXES veces). Si no se logra, el task no se abre
//   5. resumen
//   6. abrirlo       corre `nexa task open` (con --no-open solo deja el borrador). No pregunta: si la
//                    spec necesita un ajuste, se hace después con `nexa task edit <número>`
//
// Si en la entrevista el trabajo se dividió en partes, 3 a 6 se hacen por cada una: ver task-parts.ts.
//
// La IA solo aparece en 2, 3 y la comparación. Todo lo demás es código de nexa, siempre igual.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { roleLabel, runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { renderPrompt } from "../prompts/render.js";
import { checkSpec, type CheckResult, type Finding } from "../spec/check.js";
import { specFormatDescription } from "../spec/format.js";
import { plannerBrowserRule, specWriterBrowserRules } from "../spec/browser.js";
import { criteriaOverview, manualChecks, parseSpec } from "../spec/parse.js";
import { evaluateFidelity, type Fidelity } from "../review/fidelity.js";
import { draftPaths, ensureGitignored, NEXA_DIR, slugify, type DraftPaths } from "../tasks/drafts.js";
import { porcelainPath } from "../tasks/edit.js";
import { gitChanges } from "../tasks/git.js";
import { recordEvent, type SpecLog } from "../tasks/history.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { rememberProject } from "../tasks/projects.js";
import { CHAT_PREFACE, chatClosing, divisionGuide, terminalClosing } from "../tasks/interview.js";
import { profileSection, specWriterProfileRule } from "../tasks/profile.js";
import { pullBase } from "../tasks/base.js";
import { copyDependencies, HOW_TO_WRITE, parseDependencies } from "../tasks/depends.js";
import { discardParts, hasParts } from "../tasks/parts.js";
import { runTaskOpen } from "./task-open.js";
import { runParts } from "./task-parts.js";

const MAX_CORRECTIONS = 2; // 1 intento + 2 correcciones = 3 en total
const MAX_FIXES = 2; // correcciones cuando la spec no dice lo que se acordó
const COMPARE_TIMEOUT_MS = 10 * 60 * 1000;
const SPEC_WRITER_TIMEOUT_MS = 10 * 60 * 1000;
const OLD_SPEC = new Date("2000-01-01T00:00:00Z"); // la fecha que marca una spec anterior a este redactor

interface TaskNewOptions {
  slug?: string;
  reuseInterview?: boolean;
  force?: boolean;
  open: boolean; // false con --no-open: solo dejar el borrador
  continue?: boolean; // con --chat: retomar una entrevista ya guardada
  chat?: boolean; // la entrevista la hace el agente del chat: se imprime su guía y nada más
}

export async function runTaskNew(idea: string, opts: TaskNewOptions): Promise<void> {
  // --- 1. Preparar el borrador ---
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. nexa trabaja con ramas y PRs: corre `git init` primero.");
  let config = loadConfig();

  const slug = opts.slug ? slugify(opts.slug) : slugify(idea);
  if (!slug) throw new NexaError("No pude sacar un nombre de la idea. Usa --slug <nombre>.");
  const draft = draftPaths(root, slug);

  // La entrevista y la spec se hacen leyendo tu carpeta: que no sea código viejo.
  if (pullBase(root, config.base_branch)) config = loadConfig();

  if (ensureGitignored(root)) console.log("+ Agregué .nexa/ a tu .gitignore (los borradores no se suben a git)");

  if (opts.chat && opts.reuseInterview) {
    throw new NexaError("--chat es para hacer la entrevista; --reuse-interview, para usar una ya hecha. Usa solo una.");
  }
  if (opts.continue) {
    if (opts.force || opts.reuseInterview) throw new NexaError("--continue retoma la entrevista guardada: no va con --force ni --reuse-interview.");
    if (!hasContent(draft.interview)) {
      throw new NexaError(`--continue: no hay una entrevista guardada en ${draft.rel.interview}. Empieza una sin esa opción.`);
    }
    if (!opts.chat) throw new NexaError(`En la terminal, la entrevista se retoma con: nexa task edit ${draft.slug}`);
    printContinueGuide(config, idea, draft, opts.open);
    return;
  }
  if (opts.reuseInterview) {
    if (!hasContent(draft.interview) && !hasParts(draft)) {
      throw new NexaError(`--reuse-interview: no existe ${draft.rel.interview}. Corre "nexa task new" sin esa opción.`);
    }
    console.log(`= Reutilizando la entrevista de ${draft.rel.interview}`);
  } else {
    // Un borrador sin resumen ni spec es una entrevista que no terminó: no hay nada que perder.
    const abandoned = !hasContent(draft.interview) && !existsSync(draft.spec) && !hasParts(draft);
    if (existsSync(draft.dir) && !abandoned) {
      if (!opts.force) {
        throw new NexaError(
          `Ya existe el borrador ${draft.rel.dir}.\n` +
            (opts.chat
              ? "  · Para continuar la entrevista donde se quedó: --chat --continue\n"
              : `  · Para continuar la entrevista donde se quedó: nexa task edit ${draft.slug}\n`) +
            "  · Para volver a escribir la spec con la misma entrevista: --reuse-interview\n" +
            "  · Para empezar de cero (borra el borrador): --force",
        );
      }
    }
    discardParts(root, draft);
    rmSync(draft.dir, { recursive: true, force: true });
    mkdirSync(draft.dir, { recursive: true });

    // --- 2a. En el chat: el agente de esa sesión hace la entrevista y corre lo que sigue ---
    if (opts.chat) {
      printChatGuide(config, idea, draft, opts.open);
      return;
    }

    // --- 2. Entrevista (interactiva) ---
    await interview(config, root, idea, draft);
  }

  // --- Si se dividió, una spec y un task por parte ---
  if (hasParts(draft)) return runParts(config, root, draft, opts.open, idea);

  // --- 3 y 4. Redactor + check-spec, con correcciones ---
  const result = await drawSpec(config, root, draft);

  // --- 5 y 6. Resumen y abrirlo ---
  await finishDraft(draft, result, opts.open);
}

// Con la spec aprobada, el task se abre solo: si hace falta un ajuste, se hace con task edit, que la
// cambia en su rama y en el issue. --no-open deja solo el borrador, para revisarlo antes de abrirlo.
export async function finishDraft(draft: DraftPaths, result: CheckResult, open: boolean): Promise<void> {
  printPlan(draft, result);
  if (!open) {
    printDraftFooter(draft);
    console.log(`  Cuando quieras abrirlo: nexa task open ${draft.slug}`);
    return;
  }
  console.log("");
  const number = await runTaskOpen(draft.slug);
  if (result.warnings.length) {
    console.log(`\n  Las advertencias no impiden abrirlo. Para ajustar la spec: nexa task edit ${number}`);
  }
}

function hasContent(file: string): boolean {
  return existsSync(file) && readFileSync(file, "utf8").trim() !== "";
}

// La misma guía del planner, para el agente del chat (skill /nexa-new). Con la ruta completa del
// resumen: ese agente puede estar en cualquier carpeta del proyecto.
function printChatGuide(config: ReturnType<typeof loadConfig>, idea: string, draft: DraftPaths, open: boolean) {
  const guide = renderPrompt("planner", {
    idea,
    archivo_entrevista: draft.interview,
    division: divisionGuide(draft.interview),
    perfil: profileSection(config.profile),
    regla_navegador: plannerBrowserRule(config.commands.e2e),
    cierre: chatClosing(draft.interview, draft.slug, idea, config.profile, open),
  });
  console.log(`${CHAT_PREFACE}\n\n---\n\n${guide}`);
}

// Retomar en el chat una entrevista guardada: la misma guía de task edit, con el cierre del chat.
function printContinueGuide(config: ReturnType<typeof loadConfig>, idea: string, draft: DraftPaths, open: boolean) {
  const guide = renderPrompt("planner-edit", {
    archivo_entrevista: draft.interview,
    division: divisionGuide(draft.interview),
    archivo_spec: draft.spec,
    perfil: profileSection(config.profile),
    regla_navegador: plannerBrowserRule(config.commands.e2e),
    cierre: chatClosing(draft.interview, draft.slug, idea, config.profile, open),
  });
  console.log(`${CHAT_PREFACE}\n\n---\n\n${guide}`);
}

async function interview(config: ReturnType<typeof loadConfig>, root: string, idea: string, draft: DraftPaths) {
  const agent = config.roles.planner.agent;
  console.log(`\n▶ Entrevista con ${agent}.`);
  console.log("  1. Contesta las preguntas de la IA (suelen ser 3 o 4 rondas).");
  console.log('  2. Cuando diga "Listo, el resumen quedó en…", cierra la sesión (por ejemplo con /exit).');
  console.log("  Si cierras antes, no se guarda nada y tendrás que empezar de nuevo.\n");

  const prompt = renderPrompt("planner", {
    idea,
    archivo_entrevista: draft.rel.interview,
    division: divisionGuide(draft.rel.interview),
    perfil: profileSection(config.profile),
    regla_navegador: plannerBrowserRule(config.commands.e2e),
    cierre: terminalClosing(draft.rel.interview),
  });
  const r = await runAgent(config, "planner", prompt, { mode: "interactive", cwd: root });

  if (!hasContent(draft.interview) && !hasParts(draft)) {
    throw new NexaError(
      `La entrevista terminó (código ${r.exitCode}) sin escribir ${draft.rel.interview}.\n` +
        "  Vuelve a correr el comando y, al final de la plática, confirma que el alcance está claro.",
    );
  }
  console.log(`\n✓ Entrevista guardada en ${draft.rel.interview}`);
}

// root: la carpeta donde trabaja el redactor (tu proyecto, o el worktree de un task abierto).
// Al terminar, bien o mal, deja en el historial cuántas correcciones hicieron falta y por qué.
// context: lo que el redactor debe saber además del resumen (las otras partes de un trabajo dividido).
export async function drawSpec(config: ReturnType<typeof loadConfig>, root: string, draft: DraftPaths, context = ""): Promise<CheckResult> {
  // Una dependencia que no se entiende se perdería en silencio: se corrige antes de escribir nada.
  const unclear = hasContent(draft.interview) ? parseDependencies(readFileSync(draft.interview, "utf8")).problems : [];
  if (unclear.length) {
    throw new NexaError(`No entiendo de qué depende este task, según ${draft.rel.interview}: "${unclear[0]}".\n  ${HOW_TO_WRITE}, en su sección "Depende de", y repite el comando.`);
  }
  const main = mainRepoRoot(root);
  rememberProject(main);
  const started = Date.now();
  const log: SpecLog = { resultado: "error", formato: 0, comparada: false, faltan: 0, contradicen: 0, agregados: 0, diferencias: [] };
  try {
    const result = await writeSpec(config, root, draft, log, context);
    log.resultado = "aprobada";
    return result;
  } finally {
    recordEvent(main, { tipo: "spec", nombre: draft.slug, seg: Math.round((Date.now() - started) / 1000), ...log });
  }
}

async function writeSpec(config: ReturnType<typeof loadConfig>, root: string, draft: DraftPaths, log: SpecLog, context: string): Promise<CheckResult> {
  const agent = config.roles.spec_writer.agent;
  let corrections = "";
  let last: CheckResult | null = null;

  // Si ya había una spec (de otra entrevista, o la de antes de editar), no cuenta como la de ahora hasta
  // que el redactor la escriba. Se marca con una fecha imposible: así se nota aunque el texto quede igual.
  const hadSpec = existsSync(draft.spec);
  if (hadSpec) utimesSync(draft.spec, OLD_SPEC, OLD_SPEC);
  const isOldSpec = () => hadSpec && existsSync(draft.spec) && statSync(draft.spec).mtime.getTime() === OLD_SPEC.getTime();

  // Una sola foto del repo ANTES de empezar. Después de cada intento comparamos contra ella:
  // el redactor solo debería tocar su borrador (.nexa/ no aparece en git status).
  const baseline = gitChanges(root);
  const warned = new Set<string>();

  let fixes = 0; // correcciones de contenido; las de formato se cuentan con attempt
  for (let attempt = 1; attempt <= MAX_CORRECTIONS + 1; attempt++) {
    const label = corrections ? "corrigiendo la spec" : "escribiendo la spec";
    console.log(`\n✎ ${agent} está ${label}... (trabaja solo; puede tardar unos minutos)`);

    const prompt = renderPrompt("spec-writer", {
      archivo_entrevista: draft.rel.interview,
      archivo_spec: draft.rel.spec,
      formato_spec: specFormatDescription(config.commands.e2e),
      reglas_navegador: specWriterBrowserRules(config.commands.e2e),
      regla_perfil: specWriterProfileRule(config.profile),
      contexto: context,
      correcciones: corrections,
    });

    const r = await runAgent(config, "spec_writer", prompt, { mode: "headless", cwd: root, timeoutMs: SPEC_WRITER_TIMEOUT_MS });
    warnIfTouched(baseline, gitChanges(root), warned, draft.rel.dir);

    if (r.exitCode !== 0) {
      const tail = (r.stderr || r.stdout).trim().split("\n").slice(-5).join("\n  ");
      throw new NexaError(`${agent} falló con código ${r.exitCode}:\n  ${tail}`);
    }
    console.log(`  terminó en ${(r.durationMs / 1000).toFixed(0)}s`);

    if (!hasContent(draft.spec)) {
      corrections = correctionsBlock(draft, [`No existe el archivo ${draft.rel.spec}, o está vacío. Debes escribirlo.`]);
      console.log(`  ✗ no escribió ${draft.rel.spec}`);
      log.formato++;
      continue;
    }

    if (isOldSpec()) {
      corrections = correctionsBlock(draft, [
        `${draft.rel.spec} es la spec anterior: no la escribiste tú. Escríbela completa a partir del resumen, aunque quede igual.`,
      ]);
      console.log(`  ✗ no escribió ${draft.rel.spec}: ahí sigue la spec anterior`);
      log.formato++;
      continue;
    }

    // De qué depende lo copia nexa de la entrevista: no lo redacta la IA.
    if (hasContent(draft.interview)) {
      writeFileSync(draft.spec, copyDependencies(readFileSync(draft.interview, "utf8"), readFileSync(draft.spec, "utf8")));
    }

    last = checkSpec(readFileSync(draft.spec, "utf8"), { e2e: config.commands.e2e });
    if (last.ok) {
      const f = await compareWithInterview(config, root, draft);
      if (!f) return last; // no se pudo comparar: ya se avisó
      log.comparada = true;
      log.faltan += f.missing;
      log.contradicen += f.contradicts;
      log.agregados += f.added.length;
      log.diferencias.push(...f.blocking, ...f.added);
      if (!f.blocking.length && !f.added.length) {
        console.log(`  ✓ dice lo que se acordó (${f.agreements} punto${f.agreements === 1 ? "" : "s"})`);
        return last;
      }
      console.log("  ✗ la spec no dice lo mismo que la entrevista:");
      [...f.blocking, ...f.added].forEach((p) => console.log(`    - ${p}`));
      if (fixes < MAX_FIXES) {
        fixes++;
        attempt = 0; // la versión corregida vuelve a tener sus intentos de formato
        corrections = correctionsBlock(
          draft,
          [...f.blocking, ...f.added],
          "Otra persona comparó tu spec con lo acordado y encontró diferencias. La entrevista manda: agrega lo que falta, corrige " +
            "lo que contradice y quita lo que nadie acordó. Si crees que algo ya está, dilo de forma explícita en la spec.",
        );
        continue;
      }
      if (f.blocking.length) {
        log.resultado = "rechazada";
        throw new NexaError(
          `La spec no recoge todo lo acordado, y el redactor no lo resolvió en ${MAX_FIXES} correcciones. No publiqué nada:\n` +
            f.blocking.map((p) => `    - ${p}`).join("\n") +
            `\n  La spec está en ${draft.rel.spec} y la entrevista en ${draft.rel.interview}.\n` +
            howToSettle(draft),
        );
      }
      last.warnings.push(...f.added.map((message): Finding => ({ level: "warning", line: null, message })));
      return last;
    }

    console.log(`  ✗ check-spec lo rechazó (${last.errors.length} error${last.errors.length === 1 ? "" : "es"})`);
    last.errors.forEach((f) => console.log(`    ${describe(f)}`));
    log.formato++;
    corrections = correctionsBlock(draft, last.errors.map(describe));
  }

  log.resultado = "rechazada";
  if (!last) {
    throw new NexaError(
      `${agent} no escribió la spec en ${MAX_CORRECTIONS + 1} intentos, así que no abrí ni cambié nada.\n` +
        `  La entrevista sigue en ${draft.rel.interview}` +
        (hadSpec ? ` y la spec anterior en ${draft.rel.spec} (no corresponde a lo que se acaba de pedir).` : "."),
    );
  }
  throw new NexaError(
    `La spec sigue rechazada después de ${MAX_CORRECTIONS} correcciones.\n` +
      `  Puedes arreglarlo a mano en ${draft.rel.spec} y revisarlo con: nexa check-spec ${draft.rel.spec}`,
  );
}

// Qué hacer cuando la spec y la entrevista no quedan de acuerdo: depende de si el task ya está abierto.
function howToSettle(draft: DraftPaths): string {
  if (!draft.rel.dir.startsWith(NEXA_DIR)) {
    return "  Corrige la spec a mano y haz commit, o descarta el cambio con git restore y repite nexa task edit.";
  }
  return (
    `  · Para aclarar lo acordado: nexa task edit ${draft.slug}\n` +
    `  · Si la spec está bien así, o después de corregirla a mano: nexa task open ${draft.slug}`
  );
}

// Otra IA, sin haber escrito la spec, la compara con la entrevista. Si no se puede (sin cuota, formulario
// mal llenado…) devuelve null y avisa: es una revisión extra y no debe detener el task.
async function compareWithInterview(
  config: ReturnType<typeof loadConfig>,
  root: string,
  draft: DraftPaths,
): Promise<Extract<Fidelity, { valid: true }> | null> {
  if (!hasContent(draft.interview)) return null;
  console.log(`  ▶ Comparando la spec con la entrevista (${roleLabel(config, "reviewer", "headless")})...`);
  const formRel = join(NEXA_DIR, "review", `spec-${draft.slug}.json`);
  const form = join(root, formRel);
  mkdirSync(join(root, NEXA_DIR, "review"), { recursive: true });
  const originals = [draft.spec, draft.interview].map((file) => ({ file, text: readFileSync(file, "utf8") }));
  let problems: string[] = [];
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      rmSync(form, { force: true });
      const prompt = renderPrompt("spec-reviewer", {
        archivo_entrevista: draft.rel.interview,
        archivo_spec: draft.rel.spec,
        archivo_revision: formRel,
        correcciones: problems.length
          ? `\n## Correcciones pendientes\n\nTu archivo anterior tenía estos problemas. Escríbelo completo otra vez:\n\n${problems.map((p) => `- ${p}`).join("\n")}\n`
          : "",
      });
      const r = await runAgent(config, "reviewer", prompt, { mode: "headless", cwd: root, timeoutMs: COMPARE_TIMEOUT_MS });
      // Solo compara: si tocó la spec o la entrevista, se dejan como estaban.
      for (const o of originals) if (!existsSync(o.file) || readFileSync(o.file, "utf8") !== o.text) writeFileSync(o.file, o.text);
      if (r.exitCode !== 0) {
        problems = [`terminó con código ${r.exitCode}: ${(r.stderr || r.stdout).trim().split("\n").at(-1) ?? ""}`];
        break;
      }
      const result: Fidelity = existsSync(form) ? evaluateFidelity(readFileSync(form, "utf8")) : { valid: false, problems: [`no escribiste ${formRel}`] };
      if (result.valid) return result;
      problems = result.problems;
    }
  } catch (e) {
    problems = [(e as Error).message.split("\n")[0]!];
  }
  console.log(`  ⚠ No pude comparar la spec con la entrevista, así que sigo sin esa revisión: ${problems.join("; ").slice(0, 300)}`);
  return null;
}

function describe(f: Finding): string {
  return f.line ? `línea ${f.line}: ${f.message}` : f.message;
}

// El bloque que se agrega al prompt del redactor cuando check-spec rechaza su versión.
function correctionsBlock(draft: DraftPaths, problems: string[], why?: string): string {
  return [
    "",
    "## Correcciones pendientes",
    "",
    (why ?? `Un revisor automático de formato rechazó tu versión anterior de ${draft.rel.spec}.`) +
      " Corrige exactamente estos problemas y conserva todo lo demás:",
    "",
    ...problems.map((p) => `- ${p}`),
  ].join("\n");
}

// Avisa de archivos cambiados respecto a la foto inicial; cada archivo se avisa una sola vez.
function warnIfTouched(baseline: Set<string>, now: Set<string>, warned: Set<string>, ownDir: string) {
  const own = (l: string) => porcelainPath(l).startsWith(ownDir + "/");
  const touched = [...now].filter((l) => !baseline.has(l) && !warned.has(l) && !own(l));
  touched.forEach((l) => warned.add(l));
  if (touched.length) {
    console.log("\n  ⚠ ATENCIÓN: el redactor modificó archivos fuera de su borrador. Revísalos:");
    touched.forEach((l) => console.log(`    ${l}`));
  }
}

// La spec de un vistazo: título, criterios con su nombre, revisión manual y advertencias.
export function printPlan(draft: DraftPaths, result: CheckResult) {
  console.log(`\n✓ Spec aprobada: ${result.title}`);
  const parsed = parseSpec(readFileSync(draft.spec, "utf8"));
  console.log("  Criterios:");
  criteriaOverview(parsed).forEach((l) => console.log(`    ${l}`));
  const manual = manualChecks(parsed).length;
  if (manual) console.log(`  Revisión manual: ${manual} pendiente${manual === 1 ? "" : "s"} para ti en el PR`);
  if (result.warnings.length) {
    console.log("  Advertencias (no bloquean):");
    result.warnings.forEach((f) => console.log(`    ⚠ ${describe(f)}`));
  }
}

function printDraftFooter(draft: DraftPaths) {
  console.log(`\n  Borrador: ${draft.rel.dir}/`);
  console.log(`    entrevista.md   el resumen de la plática`);
  console.log(`    spec.md         la spec: revísala, puedes editarla a mano`);
  console.log(`\n  Si lo editas, vuelve a revisarlo con: nexa check-spec ${draft.rel.spec}`);
}
