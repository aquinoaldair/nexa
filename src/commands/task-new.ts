// `nexa task new "<idea>"`: de una idea a un plano (spec) aprobado por el inspector.
//
//   1. borrador     .nexa/drafts/<slug>/  (y .nexa/ en .gitignore)
//   2. entrevista   planner, INTERACTIVO: platica contigo y escribe entrevista.md
//   3. dibujante    spec_writer, HEADLESS: lee la entrevista y escribe spec.md
//   4. inspector    check-spec; si rechaza, el dibujante corrige (máx. MAX_CORRECTIONS veces)
//   5. resumen
//
// La IA solo aparece en 2 y 3. Todo lo demás es código de nexa, siempre igual.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { runAgent } from "../agents/run.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { renderPrompt } from "../prompts/render.js";
import { checkSpec, type CheckResult, type Finding } from "../spec/check.js";
import { specFormatDescription } from "../spec/format.js";
import { draftPaths, ensureGitignored, slugify, type DraftPaths } from "../tasks/drafts.js";

const MAX_CORRECTIONS = 2; // 1 intento + 2 correcciones = 3 en total
const SPEC_WRITER_TIMEOUT_MS = 10 * 60 * 1000;

interface TaskNewOptions {
  slug?: string;
  reuseInterview?: boolean;
  force?: boolean;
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

  if (opts.reuseInterview) {
    if (!hasContent(draft.interview)) {
      throw new NexaError(`--reuse-interview: no existe ${draft.rel.interview}. Corre "nexa task new" sin esa opción.`);
    }
    console.log(`= Reutilizando la entrevista de ${draft.rel.interview}`);
  } else {
    if (existsSync(draft.dir)) {
      if (!opts.force) {
        throw new NexaError(
          `Ya existe el borrador ${draft.rel.dir}.\n` +
            "  · Para volver a dibujar el plano con la misma entrevista: --reuse-interview\n" +
            "  · Para empezar de cero (borra el borrador): --force",
        );
      }
      rmSync(draft.dir, { recursive: true, force: true });
    }
    mkdirSync(draft.dir, { recursive: true });

    // --- 2. Entrevista (interactiva) ---
    await interview(config, root, idea, draft);
  }

  // --- 3 y 4. Dibujante + inspector, con correcciones ---
  const result = await drawSpec(config, root, draft);

  // --- 5. Resumen ---
  printSummary(draft, result);
}

function hasContent(file: string): boolean {
  return existsSync(file) && readFileSync(file, "utf8").trim() !== "";
}

async function interview(config: ReturnType<typeof loadConfig>, root: string, idea: string, draft: DraftPaths) {
  const agent = config.roles.planner.agent;
  console.log(`\n▶ Entrevista con ${agent}.`);
  console.log("  1. Contesta las preguntas de la IA (suelen ser 3 o 4 rondas).");
  console.log('  2. Cuando diga "Listo, el resumen quedó en…", cierra la sesión (por ejemplo con /exit).');
  console.log("  Si cierras antes, no se guarda nada y tendrás que empezar de nuevo.\n");

  const prompt = renderPrompt("planner", { idea, archivo_entrevista: draft.rel.interview });
  const r = await runAgent(config, "planner", prompt, { mode: "interactive", cwd: root });

  if (!hasContent(draft.interview)) {
    throw new NexaError(
      `La entrevista terminó (código ${r.exitCode}) sin escribir ${draft.rel.interview}.\n` +
        "  Vuelve a correr el comando y, al final de la plática, confirma que el alcance está claro.",
    );
  }
  console.log(`\n✓ Entrevista guardada en ${draft.rel.interview}`);
}

async function drawSpec(config: ReturnType<typeof loadConfig>, root: string, draft: DraftPaths): Promise<CheckResult> {
  const agent = config.roles.spec_writer.agent;
  let corrections = "";
  let last: CheckResult | null = null;

  // Una sola foto del repo ANTES de empezar. Después de cada intento comparamos contra ella:
  // el dibujante solo debería tocar su borrador (.nexa/ no aparece en git status).
  const baseline = gitChanges(root);
  const warned = new Set<string>();

  for (let attempt = 1; attempt <= MAX_CORRECTIONS + 1; attempt++) {
    const label = attempt === 1 ? "escribiendo el plano" : `corrigiendo el plano (corrección ${attempt - 1}/${MAX_CORRECTIONS})`;
    console.log(`\n✎ ${agent} está ${label}... (trabaja solo; puede tardar unos minutos)`);

    const prompt = renderPrompt("spec-writer", {
      archivo_entrevista: draft.rel.interview,
      archivo_spec: draft.rel.spec,
      formato_spec: specFormatDescription(),
      correcciones: corrections,
    });

    const r = await runAgent(config, "spec_writer", prompt, { mode: "headless", cwd: root, timeoutMs: SPEC_WRITER_TIMEOUT_MS });
    warnIfTouched(baseline, gitChanges(root), warned);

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

    last = checkSpec(readFileSync(draft.spec, "utf8"));
    if (last.ok) return last;

    console.log(`  ✗ el inspector lo rechazó (${last.errors.length} error${last.errors.length === 1 ? "" : "es"})`);
    last.errors.forEach((f) => console.log(`    ${describe(f)}`));
    corrections = correctionsBlock(draft, last.errors.map(describe));
  }

  throw new NexaError(
    `El plano sigue rechazado después de ${MAX_CORRECTIONS} correcciones.\n` +
      `  Puedes arreglarlo a mano en ${draft.rel.spec} y revisarlo con: nexa check-spec ${draft.rel.spec}`,
  );
}

function describe(f: Finding): string {
  return f.line ? `línea ${f.line}: ${f.message}` : f.message;
}

// El bloque que se agrega al prompt del dibujante cuando el inspector rechaza su versión.
function correctionsBlock(draft: DraftPaths, problems: string[]): string {
  return [
    "",
    "## Correcciones pendientes",
    "",
    `Un inspector automático rechazó tu versión anterior de ${draft.rel.spec}. ` +
      "Corrige exactamente estos problemas y conserva todo lo demás:",
    "",
    ...problems.map((p) => `- ${p}`),
  ].join("\n");
}

// Archivos con cambios según git (sin .nexa/, que está ignorado).
function gitChanges(root: string): Set<string> {
  const out = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8" });
  return new Set(out.split("\n").filter(Boolean));
}

// Avisa de archivos cambiados respecto a la foto inicial; cada archivo se avisa una sola vez.
function warnIfTouched(baseline: Set<string>, now: Set<string>, warned: Set<string>) {
  const touched = [...now].filter((l) => !baseline.has(l) && !warned.has(l));
  touched.forEach((l) => warned.add(l));
  if (touched.length) {
    console.log("\n  ⚠ ATENCIÓN: el dibujante modificó archivos fuera de su borrador. Revísalos:");
    touched.forEach((l) => console.log(`    ${l}`));
  }
}

function printSummary(draft: DraftPaths, result: CheckResult) {
  console.log(`\n✓ Plano aprobado: ${result.title}`);
  console.log(`  Criterios: ${result.criteria.join(", ")}`);
  if (result.warnings.length) {
    console.log("  Advertencias del inspector (no bloquean):");
    result.warnings.forEach((f) => console.log(`    ⚠ ${describe(f)}`));
  }
  console.log(`\n  Borrador: ${draft.rel.dir}/`);
  console.log(`    entrevista.md   el resumen de la plática`);
  console.log(`    spec.md         el plano: revísalo, puedes editarlo a mano`);
  console.log(`\n  Si lo editas, vuelve a revisarlo con: nexa check-spec ${draft.rel.spec}`);
  console.log(`  Siguiente: nexa task open ${draft.slug}   (paso 6, aún no construido: issue y rama en GitHub)`);
}
