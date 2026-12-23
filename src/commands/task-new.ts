// `nexa task new "<idea>"`: de una idea a una spec aprobada por check-spec.
//
//   1. borrador     .nexa/drafts/<slug>/  (y .nexa/ en .gitignore)
//   2. entrevista   planner, INTERACTIVO: platica contigo y escribe entrevista.md
//   3. redactor    spec_writer, HEADLESS: lee la entrevista y escribe spec.md
//   4. formato      check-spec; si rechaza, el redactor corrige (máx. MAX_CORRECTIONS veces)
//   5. resumen
//   6. abrirlo       corre `nexa task open` (con --no-open solo deja el borrador). No pregunta: si la
//                    spec necesita un ajuste, se hace después con `nexa task edit <número>`
//
// La IA solo aparece en 2 y 3. Todo lo demás es código de nexa, siempre igual.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { renderPrompt } from "../prompts/render.js";
import { checkSpec, type CheckResult, type Finding } from "../spec/check.js";
import { specFormatDescription } from "../spec/format.js";
import { plannerBrowserRule, specWriterBrowserRules } from "../spec/browser.js";
import { criteriaOverview, manualChecks, parseSpec } from "../spec/parse.js";
import { draftPaths, ensureGitignored, slugify, type DraftPaths } from "../tasks/drafts.js";
import { porcelainPath } from "../tasks/edit.js";
import { gitChanges } from "../tasks/git.js";
import { CHAT_PREFACE, chatClosing, terminalClosing } from "../tasks/interview.js";
import { profileSection, specWriterProfileRule } from "../tasks/profile.js";
import { runTaskOpen } from "./task-open.js";

const MAX_CORRECTIONS = 2; // 1 intento + 2 correcciones = 3 en total
const SPEC_WRITER_TIMEOUT_MS = 10 * 60 * 1000;
const OLD_SPEC = new Date("2000-01-01T00:00:00Z"); // la fecha que marca una spec anterior a este redactor

interface TaskNewOptions {
  slug?: string;
  reuseInterview?: boolean;
  force?: boolean;
  open: boolean; // false con --no-open: solo dejar el borrador
  chat?: boolean; // la entrevista la hace el agente del chat: se imprime su guía y nada más
}

export async function runTaskNew(idea: string, opts: TaskNewOptions): Promise<void> {
  // --- 1. Preparar el borrador ---
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. nexa trabaja con ramas y PRs: corre `git init` primero.");
  const config = loadConfig();

  const slug = opts.slug ? slugify(opts.slug) : slugify(idea);
  if (!slug) throw new NexaError("No pude sacar un nombre de la idea. Usa --slug <nombre>.");
  const draft = draftPaths(root, slug);

  if (ensureGitignored(root)) console.log("+ Agregué .nexa/ a tu .gitignore (los borradores no se suben a git)");

  if (opts.chat && opts.reuseInterview) {
    throw new NexaError("--chat es para hacer la entrevista; --reuse-interview, para usar una ya hecha. Usa solo una.");
  }
  if (opts.reuseInterview) {
    if (!hasContent(draft.interview)) {
      throw new NexaError(`--reuse-interview: no existe ${draft.rel.interview}. Corre "nexa task new" sin esa opción.`);
    }
    console.log(`= Reutilizando la entrevista de ${draft.rel.interview}`);
  } else {
    // Un borrador sin resumen ni spec es una entrevista que no terminó: no hay nada que perder.
    const abandoned = !hasContent(draft.interview) && !existsSync(draft.spec);
    if (existsSync(draft.dir) && !abandoned) {
      if (!opts.force) {
        throw new NexaError(
          `Ya existe el borrador ${draft.rel.dir}.\n` +
            "  · Para volver a escribir la spec con la misma entrevista: --reuse-interview\n" +
            "  · Para empezar de cero (borra el borrador): --force",
        );
      }
    }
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
    console.log(`\n  Las advertencias de check-spec no impiden abrirlo. Para ajustar la spec: nexa task edit ${number}`);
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
    perfil: profileSection(config.profile),
    regla_navegador: plannerBrowserRule(config.commands.e2e),
    cierre: terminalClosing(draft.rel.interview),
  });
  const r = await runAgent(config, "planner", prompt, { mode: "interactive", cwd: root });

  if (!hasContent(draft.interview)) {
    throw new NexaError(
      `La entrevista terminó (código ${r.exitCode}) sin escribir ${draft.rel.interview}.\n` +
        "  Vuelve a correr el comando y, al final de la plática, confirma que el alcance está claro.",
    );
  }
  console.log(`\n✓ Entrevista guardada en ${draft.rel.interview}`);
}

// root: la carpeta donde trabaja el redactor (tu proyecto, o el worktree de un task abierto).
export async function drawSpec(config: ReturnType<typeof loadConfig>, root: string, draft: DraftPaths): Promise<CheckResult> {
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

  for (let attempt = 1; attempt <= MAX_CORRECTIONS + 1; attempt++) {
    const label = attempt === 1 ? "escribiendo la spec" : `corrigiendo la spec (corrección ${attempt - 1}/${MAX_CORRECTIONS})`;
    console.log(`\n✎ ${agent} está ${label}... (trabaja solo; puede tardar unos minutos)`);

    const prompt = renderPrompt("spec-writer", {
      archivo_entrevista: draft.rel.interview,
      archivo_spec: draft.rel.spec,
      formato_spec: specFormatDescription(config.commands.e2e),
      reglas_navegador: specWriterBrowserRules(config.commands.e2e),
      regla_perfil: specWriterProfileRule(config.profile),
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
      continue;
    }

    if (isOldSpec()) {
      corrections = correctionsBlock(draft, [
        `${draft.rel.spec} es la spec anterior: no la escribiste tú. Escríbela completa a partir del resumen, aunque quede igual.`,
      ]);
      console.log(`  ✗ no escribió ${draft.rel.spec}: ahí sigue la spec anterior`);
      continue;
    }

    last = checkSpec(readFileSync(draft.spec, "utf8"), { e2e: config.commands.e2e });
    if (last.ok) return last;

    console.log(`  ✗ check-spec lo rechazó (${last.errors.length} error${last.errors.length === 1 ? "" : "es"})`);
    last.errors.forEach((f) => console.log(`    ${describe(f)}`));
    corrections = correctionsBlock(draft, last.errors.map(describe));
  }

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

function describe(f: Finding): string {
  return f.line ? `línea ${f.line}: ${f.message}` : f.message;
}

// El bloque que se agrega al prompt del redactor cuando check-spec rechaza su versión.
function correctionsBlock(draft: DraftPaths, problems: string[]): string {
  return [
    "",
    "## Correcciones pendientes",
    "",
    `Un revisor automático de formato rechazó tu versión anterior de ${draft.rel.spec}. ` +
      "Corrige exactamente estos problemas y conserva todo lo demás:",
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
    console.log("  Advertencias de check-spec (no bloquean):");
    result.warnings.forEach((f) => console.log(`    ⚠ ${describe(f)}`));
  }
}

function printDraftFooter(draft: DraftPaths) {
  console.log(`\n  Borrador: ${draft.rel.dir}/`);
  console.log(`    entrevista.md   el resumen de la plática`);
  console.log(`    spec.md         la spec: revísala, puedes editarla a mano`);
  console.log(`\n  Si lo editas, vuelve a revisarlo con: nexa check-spec ${draft.rel.spec}`);
}
