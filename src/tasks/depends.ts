// De qué depende un task: otros tasks o PRs que deben estar unidos a la rama base antes de programarlo.
//
// Se acuerda en la entrevista, en la sección "Depende de", y nexa la copia tal cual a la spec: no la
// redacta una IA. task run la lee de la spec y, si algo falta, no empieza.
//
//   - Task #12 — Registrar pagos     el PR de ese task
//   - MR !45   /   PR #45            un PR en particular, aunque no lo haya hecho nexa
//   - Parte 1                        solo en la entrevista de un trabajo dividido (ver parts.ts)
//   - Borrador registrar-pagos       una parte que todavía no se abre: al abrirla, nexa pone su número

import type { Forge, ForgePr } from "../forge/types.js";
import { normalizeHeading, parseSpec } from "../spec/parse.js";

export const DEPENDS_SECTION = "Depende de";
export const DIVISION_SECTION = "División";

export type Dependency =
  | { kind: "task"; number: number; text: string }
  | { kind: "pr"; number: number; text: string }
  | { kind: "parte"; number: number; text: string }
  | { kind: "borrador"; slug: string; text: string };

const NONE = /^(ningun[oa]?|nada|no\b|n\/a|sin dependencias|-+$|—$)/;
const REF = /(\bpartes?\s*#?)(\d+)|(\b(?:mr|pr|merge request|pull request)\s*[#!]?|!)(\d+)|#(\d+)/gi;

const sectionBody = (text: string, heading: string) =>
  parseSpec(text).sections.find((s) => s.key === normalizeHeading(heading))?.body ?? "";

// Lo que dice "Depende de" en una spec o una entrevista. `problems`: los renglones que no se entienden;
// no se ignoran, porque serían una dependencia perdida.
export function parseDependencies(text: string): { deps: Dependency[]; problems: string[] } {
  const deps: Dependency[] = [];
  const problems: string[] = [];
  const lines = sectionBody(text, DEPENDS_SECTION)
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*[-*]\s+(\[[ xX]\]\s+)?/, "").trim())
    .filter(Boolean);
  for (const line of lines) {
    // Después de " — " va la descripción: un número ahí no es una dependencia.
    const [head = "", ...rest] = line.split(/\s+[—–]\s+/);
    const title = rest.length ? ` — ${rest.join(" — ")}` : "";
    const draft = /^borrador\s+`?([a-z0-9-]+)`?/i.exec(head);
    if (draft) {
      deps.push({ kind: "borrador", slug: draft[1]!, text: `Borrador ${draft[1]}${title}` });
      continue;
    }
    const refs = [...head.matchAll(REF)];
    // "Partes 1 y 2": el 2 quedaría fuera sin que nadie lo note.
    const loose = /(?:,|\by\b)\s*\d/i.test(head.replace(REF, ""));
    if (loose || (!refs.length && !NONE.test(normalizeHeading(line).replace(/[*_`(]/g, "")))) problems.push(line);
    for (const m of refs) {
      const own = refs.length === 1 ? title : "";
      if (m[2]) deps.push({ kind: "parte", number: Number(m[2]), text: `Parte ${m[2]}${own}` });
      else if (m[4]) {
        const gitlab = /mr|merge|!/i.test(m[3]!);
        deps.push({ kind: "pr", number: Number(m[4]), text: `${gitlab ? "MR !" : "PR #"}${m[4]}${own}` });
      } else deps.push({ kind: "task", number: Number(m[5]), text: `Task #${m[5]}${own}` });
    }
  }
  const seen = new Set<string>();
  const key = (d: Dependency) => `${d.kind}:${d.kind === "borrador" ? d.slug : d.number}`;
  return { deps: deps.filter((d) => !seen.has(key(d)) && seen.add(key(d))), problems };
}

// "Parte 2 de 3 de «pagos»", si la spec es una parte de un trabajo dividido.
export function divisionOf(text: string): string | null {
  return sectionBody(text, DIVISION_SECTION).replace(/^\s*[-*]\s+/m, "").trim() || null;
}

// Deja la sección con ese contenido, al principio del documento (antes de la primera); vacío, la quita.
export function setSection(text: string, heading: string, body: string): string {
  const lines = text.split(/\r?\n/);
  for (const s of parseSpec(text).sections.filter((x) => x.key === normalizeHeading(heading)).reverse()) {
    lines.splice(s.line - 1, 1 + s.body.split("\n").length);
  }
  if (!body.trim()) return lines.join("\n");
  const first = parseSpec(lines.join("\n")).sections[0];
  const at = first ? first.line - 1 : lines.length;
  lines.splice(at, 0, `## ${heading}`, ...body.trim().split("\n"), "");
  return lines.join("\n");
}

export const dependencyLines = (deps: Dependency[]) => deps.map((d) => `- ${d.text}`).join("\n");

// Copia a la spec lo que dice la entrevista sobre dependencias y división.
export function copyDependencies(interview: string, spec: string): string {
  const withDeps = setSection(spec, DEPENDS_SECTION, dependencyLines(parseDependencies(interview).deps));
  return setSection(withDeps, DIVISION_SECTION, sectionBody(interview, DIVISION_SECTION));
}

// El aviso para el issue y la tarea en commander, o null si no depende de nada.
export function dependencyWarning(specText: string): string | null {
  const { deps } = parseDependencies(specText);
  if (!deps.length) return null;
  return `⛔ No ejecutar hasta que esto esté unido a la rama principal: ${deps.map((d) => d.text).join("; ")}`;
}

export const HOW_TO_WRITE = 'Escribe "Task #12", "MR !45" o "PR #45", uno por renglón, o "Ninguna"';

// ¿Ya está en la rama base? Devuelve por qué no y qué hacer, o null si ya está. Lanza si no se pudo consultar.
export function dependencyProblem(forge: Forge, base: string, dep: Dependency): string | null {
  if (dep.kind === "parte" || dep.kind === "borrador") return `${dep.text}: todavía no tiene número de task. Cámbialo por el suyo en la spec.`;
  const prs = dep.kind === "pr" ? [forge.pullRequest(dep.number)] : forge.taskPrs(dep.number);
  const name = (p: ForgePr) => `${forge.pr} ${forge.kind === "gitlab" ? "!" : "#"}${p.number}`;
  const merged = prs.filter((p) => p.state === "MERGED");
  if (merged.some((p) => p.base === base)) return null;
  const open = prs.find((p) => p.state === "OPEN");
  if (open) return `${dep.text}: su ${name(open)} sigue abierto. Únelo primero: ${open.url}`;
  if (merged[0]) return `${dep.text}: su ${name(merged[0])} se unió a ${merged[0].base}, no a ${base}: ${merged[0].url}`;
  const drop = "o quita la dependencia con nexa task edit";
  if (prs[0]) return `${dep.text}: su ${name(prs[0])} se cerró sin unir. Decide: hazlo de otra forma, ${drop}. ${prs[0].url}`;
  if (forge.issueClosed(dep.number)) return `${dep.text}: su issue está cerrado y no encontré un ${forge.pr} unido. Apunta al ${forge.pr} que lo hizo, ${drop}.`;
  return `${dep.text}: todavía no tiene ${forge.pr}. Córrelo primero: nexa task run ${dep.number}`;
}

// Lo que impide abrir el task de una spec por sus dependencias, o null.
export function openBlocker(specText: string): string | null {
  const { deps, problems } = parseDependencies(specText);
  if (problems.length) return `No entiendo de qué depende: "${problems[0]}". ${HOW_TO_WRITE}.`;
  for (const d of deps) {
    if (d.kind === "borrador") return `Depende del borrador ${d.slug}, que todavía no se abre. Ábrelo primero: nexa task open ${d.slug}`;
    if (d.kind === "parte") return `Depende de "${d.text}", que no es un task. ${HOW_TO_WRITE}.`;
  }
  return null;
}
