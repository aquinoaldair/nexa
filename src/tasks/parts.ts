// Un trabajo grande dividido en partes: una sola entrevista, un task por parte.
//
//   .nexa/drafts/pagos/entrevista.md                      el resumen general
//   .nexa/drafts/pagos/partes/1-registrar-pagos.md        el resumen de cada parte (con su "Depende de")
//   .nexa/drafts/pagos/partes/2-recordatorio.md
//   .nexa/drafts/pagos/partes/estado.json                 qué ya se escribió y qué ya se abrió
//
// Cada parte se vuelve un borrador normal (.nexa/drafts/registrar-pagos/), con su spec. "Parte 1" pasa a
// "Borrador registrar-pagos" y, al abrirse, a "Task #12". Con el estado, repetir el comando sigue donde
// se quedó: no reescribe specs aprobadas ni abre dos veces una parte.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NexaError } from "../errors.js";
import { normalizeHeading, parseSpec } from "../spec/parse.js";
import { DEPENDS_SECTION, dependencyLines, DIVISION_SECTION, HOW_TO_WRITE, parseDependencies, setSection, type Dependency } from "./depends.js";
import { draftPaths, NEXA_DIR, slugify, type DraftPaths } from "./drafts.js";

export const PARTS_DIR = "partes";
const STATE = "estado.json";

export interface Part {
  number: number;
  slug: string;
  title: string;
  text: string; // el resumen, como lo escribió el entrevistador
  deps: Dependency[];
}

interface PartState {
  huella: string; // del resumen con el que se creó su borrador
  aprobada?: boolean;
  numero?: number; // el task, ya abierto
  titulo?: string;
}
export type PartsState = Record<string, PartState>;

const partsDir = (draft: DraftPaths) => join(draft.dir, PARTS_DIR);
const partFiles = (draft: DraftPaths) =>
  existsSync(partsDir(draft)) ? readdirSync(partsDir(draft)).filter((f) => f.endsWith(".md")).sort((a, b) => parseInt(a) - parseInt(b)) : [];

export const hasParts = (draft: DraftPaths) => partFiles(draft).length > 0;

// Todo lo acordado, para saber si una edición cambió algo.
export const partsText = (draft: DraftPaths) => partFiles(draft).map((f) => `${f}\n${readFileSync(join(partsDir(draft), f), "utf8")}`).join("\n");

export const fingerprint = (part: Part, total: number) => createHash("sha256").update(`${part.number}/${total}\n${part.text}`).digest("hex");

export function readParts(draft: DraftPaths): Part[] {
  const problems: string[] = [];
  const parts = partFiles(draft).map((file, i): Part => {
    const text = readFileSync(join(partsDir(draft), file), "utf8");
    const m = /^(\d+)-(.+)\.md$/.exec(file);
    const number = Number(m?.[1]);
    const slug = slugify(m?.[2] ?? "");
    if (!m || !slug || number !== i + 1) problems.push(`${file}: los archivos van numerados desde 1, sin saltos (1-nombre-corto.md, 2-otro.md…)`);
    if (!text.trim()) problems.push(`${file}: está vacío`);
    if (slug === draft.slug) problems.push(`${file}: se llama igual que el trabajo completo; dale otro nombre`);
    const { deps, problems: unclear } = parseDependencies(text);
    for (const u of unclear) problems.push(`${file}: no entiendo de qué depende: "${u}". ${HOW_TO_WRITE}. Para otra parte: "Parte 1"`);
    for (const d of deps) {
      if (d.kind === "parte" && (d.number < 1 || d.number >= number)) problems.push(`${file}: depende de la parte ${d.number}, y solo puede depender de una anterior`);
      if (d.kind === "borrador") problems.push(`${file}: usa "Parte <número>" y no "${d.text}"`);
    }
    const title = (parseSpec(text).title ?? slug).replace(/^resumen de la entrevista:\s*/i, "");
    return { number, slug, title, text, deps };
  });
  if (parts.length === 1) problems.push("solo hay una parte: si el trabajo no se divide, borra la carpeta partes/ y deja todo en entrevista.md");
  if (new Set(parts.map((p) => p.slug)).size !== parts.length) problems.push("hay dos partes con el mismo nombre");
  if (problems.length) {
    throw new NexaError(`Las partes de ${join(draft.rel.dir, PARTS_DIR)}/ tienen problemas. No publiqué nada:\n${problems.map((p) => `    - ${p}`).join("\n")}`);
  }
  return parts;
}

export function readState(draft: DraftPaths): PartsState {
  const file = join(partsDir(draft), STATE);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as PartsState;
  } catch {
    throw new NexaError(`No pude leer ${join(draft.rel.dir, PARTS_DIR, STATE)}: no sé qué partes ya se abrieron. Revísalo antes de seguir.`);
  }
}

export function saveState(draft: DraftPaths, state: PartsState): void {
  writeFileSync(join(partsDir(draft), STATE), JSON.stringify(state, null, 2) + "\n");
}

// El resumen de una parte, listo para su borrador: con su lugar en la división y sin "Parte N".
export function partInterview(part: Part, parts: Part[], parent: string, state: PartsState): string {
  const deps = part.deps.map((d): Dependency => {
    if (d.kind !== "parte") return d;
    const other = parts[d.number - 1]!;
    const opened = state[other.slug];
    return opened?.numero
      ? { kind: "task", number: opened.numero, text: `Task #${opened.numero} — ${opened.titulo ?? other.title}` }
      : { kind: "borrador", slug: other.slug, text: `Borrador ${other.slug} — ${other.title}` };
  });
  const withDeps = setSection(part.text, DEPENDS_SECTION, dependencyLines(deps) || "Ninguna");
  return setSection(withDeps, DIVISION_SECTION, `Parte ${part.number} de ${parts.length} de «${parent}»`);
}

// Al empezar de cero: los borradores de las partes que no se abrieron se van con el del trabajo completo.
export function discardParts(root: string, draft: DraftPaths): void {
  if (!existsSync(join(partsDir(draft), STATE))) return;
  for (const [slug, s] of Object.entries(readState(draft))) {
    if (!s.numero) rmSync(draftPaths(root, slug).dir, { recursive: true, force: true });
  }
}

// Un borrador se abrió: los que dependían de él ya pueden decir su número.
export function noteOpened(root: string, slug: string, number: number, title: string): void {
  const dir = join(root, NEXA_DIR, "drafts");
  if (!existsSync(dir)) return;
  const line = new RegExp(`^- Borrador ${slug}( — .*)?$`, "gm");
  for (const name of readdirSync(dir)) {
    const draft = draftPaths(root, name);
    for (const file of [draft.interview, draft.spec]) {
      if (!existsSync(file)) continue;
      const text = readFileSync(file, "utf8");
      const next = text.replace(line, () => `- Task #${number} — ${title}`);
      if (next !== text) writeFileSync(file, next);
    }
    if (!existsSync(join(partsDir(draft), STATE))) continue;
    const state = readState(draft);
    if (state[slug]) saveState(draft, { ...state, [slug]: { ...state[slug], numero: number, titulo: title } });
  }
}

// Partes que no dependen una de la otra pero tocan los mismos archivos: se pueden correr a la vez, y
// quizá choquen al unirse.
export function overlaps(parts: Part[]): { a: Part; b: Part; files: string[] }[] {
  const needs = (p: Part): Set<number> => {
    const all = new Set<number>();
    for (const d of p.deps) if (d.kind === "parte") [d.number, ...needs(parts[d.number - 1]!)].forEach((n) => all.add(n));
    return all;
  };
  const files = (p: Part) => {
    const body = parseSpec(p.text).sections.find((s) => s.key === normalizeHeading("Archivos relevantes"))?.body ?? "";
    return new Set([...body.matchAll(/[\w.@[\]-]+(?:\/[\w.@[\]-]+)+/g)].map((m) => m[0]).filter((f) => /\.\w+$/.test(f)));
  };
  const out: { a: Part; b: Part; files: string[] }[] = [];
  for (const b of parts) {
    for (const a of parts.slice(0, b.number - 1)) {
      const shared = needs(b).has(a.number) ? [] : [...files(a)].filter((f) => files(b).has(f));
      if (shared.length) out.push({ a, b, files: shared });
    }
  }
  return out;
}

// Crea (o rehace, si su resumen cambió) el borrador de una parte.
export function createPartDraft(root: string, part: Part, parts: Part[], parent: DraftPaths, state: PartsState): DraftPaths {
  const draft = draftPaths(root, part.slug);
  mkdirSync(draft.dir, { recursive: true });
  writeFileSync(draft.interview, partInterview(part, parts, parent.slug, state));
  return draft;
}
