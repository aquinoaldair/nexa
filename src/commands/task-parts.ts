// Un trabajo dividido (ver tasks/parts.ts): primero se escriben y revisan TODAS las specs, y solo si
// todas quedan aprobadas se abren los tasks, en orden. Así un problema en la parte 3 aparece antes de
// que haya algo publicado. Si algo se corta, repetir el mismo comando sigue donde se quedó.

import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { loadConfig } from "../config/load.js";
import { NexaError } from "../errors.js";
import { shellQuote } from "../project/coverage.js";
import { draftPaths, type DraftPaths } from "../tasks/drafts.js";
import { createPartDraft, fingerprint, hasParts, overlaps, PARTS_DIR, readParts, readState, saveState, type Part } from "../tasks/parts.js";
import { findRepoRoot } from "../config/paths.js";
import { drawSpec, printPlan } from "./task-new.js";
import { findTaskBySlug, runTaskOpen } from "./task-open.js";

type Config = ReturnType<typeof loadConfig>;

// Escribe las specs de todas las partes y, si open, abre los tasks.
export async function runParts(config: Config, root: string, parent: DraftPaths, open: boolean, idea = parent.slug): Promise<void> {
  const parts = readParts(parent);
  const state = readState(parent);
  const total = parts.length;
  console.log(`\nEl trabajo se dividió en ${total} partes:`);
  parts.forEach((p) => console.log(`  ${p.number}. ${p.title}`));

  // Los nombres de las partes nuevas deben estar libres: ni un borrador ajeno ni un task.
  for (const p of parts.filter((x) => !state[x.slug])) {
    const task = findTaskBySlug(root, p.slug);
    const taken = task ? `el task #${task.number}` : existsSync(draftPaths(root, p.slug).dir) ? "un borrador" : null;
    if (taken) {
      throw new NexaError(
        `Ya existe ${taken} con el nombre "${p.slug}". No publiqué nada.\n` +
          `  Cambia el nombre de ${join(parent.rel.dir, PARTS_DIR)}/${p.number}-….md y repite el comando.`,
      );
    }
  }

  const again = `nexa task new --slug ${parent.slug} --reuse-interview ${open ? "" : "--no-open "}${shellQuote(idea)}`;
  for (const p of parts) {
    const print = fingerprint(p, total);
    const known = state[p.slug];
    if (known?.numero) {
      console.log(`\n= Parte ${p.number} de ${total}: ya es el task #${known.numero}`);
      continue;
    }
    const same = known?.huella === print && existsSync(draftPaths(root, p.slug).interview);
    if (same && known.aprobada && existsSync(draftPaths(root, p.slug).spec)) {
      console.log(`\n= Parte ${p.number} de ${total}: su spec ya estaba aprobada`);
      continue;
    }
    console.log(`\n── Parte ${p.number} de ${total}: ${p.title}`);
    const draft = same ? draftPaths(root, p.slug) : createPartDraft(root, p, parts, parent, state);
    state[p.slug] = { huella: print };
    saveState(parent, state);
    try {
      printPlan(draft, await drawSpec(config, root, draft, partContext(p, parts, parent)));
    } catch (e) {
      const opened = parts.filter((x) => state[x.slug]?.numero).map((x) => `#${state[x.slug]!.numero}`);
      throw new NexaError(
        `${(e as Error).message}\n\n` +
          `  Falló la parte ${p.number} de ${total}. ${opened.length ? `Ya estaban abiertos: ${opened.join(", ")}.` : "No abrí ninguna."}\n` +
          `  Al resolverlo, sigue donde se quedó con:\n    ${again}`,
      );
    }
    state[p.slug] = { huella: print, aprobada: true };
    saveState(parent, state);
  }

  if (!open) {
    console.log(`\n✓ ${total} specs aprobadas. No abrí ningún task. Las specs:`);
    parts.forEach((p) => console.log(`    ${draftPaths(root, p.slug).rel.spec}`));
    console.log(`  Cuando quieras abrirlas todas, en orden: nexa task open ${parent.slug}`);
    return;
  }
  await openParts(root, parent, parts);
}

// `nexa task open <nombre>`: un borrador normal, o todas las partes de uno dividido.
export async function runOpen(slug: string): Promise<void> {
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git.");
  const draft = draftPaths(root, slug);
  if (!hasParts(draft)) {
    await runTaskOpen(slug);
    return;
  }
  const parts = readParts(draft);
  const state = readState(draft);
  const total = parts.length;
  const pending = parts.filter((p) => {
    const s = state[p.slug];
    return !s?.numero && !(s?.aprobada && s.huella === fingerprint(p, total) && existsSync(draftPaths(root, p.slug).spec));
  });
  if (pending.length) {
    throw new NexaError(
      `Faltan specs por escribir o aprobar: ${pending.map((p) => `parte ${p.number}`).join(", ")}. No abrí nada.\n` +
        `  Escríbelas con: nexa task new --slug ${slug} --reuse-interview ${shellQuote(slug)}`,
    );
  }
  await openParts(root, draft, parts);
}

async function openParts(root: string, parent: DraftPaths, parts: Part[]): Promise<void> {
  const waits = new Map<string, string[]>();
  for (const p of parts) {
    if (readState(parent)[p.slug]?.numero) continue;
    console.log(`\n── Abriendo la parte ${p.number} de ${parts.length}`);
    try {
      await runTaskOpen(p.slug); // al abrirse, anota su número en el estado y en las que dependen de ella
    } catch (e) {
      const opened = Object.values(readState(parent)).flatMap((s) => (s.numero ? [`#${s.numero}`] : []));
      throw new NexaError(
        `${(e as Error).message}\n\n` +
          `  No pude abrir la parte ${p.number} de ${parts.length}. ${opened.length ? `Ya quedaron abiertos: ${opened.join(", ")}.` : "No quedó ninguna abierta antes."}\n` +
          `  Al resolverlo, abre las que faltan con: nexa task open ${parent.slug}`,
      );
    }
  }

  const state = readState(parent);
  const number = (p: Part) => state[p.slug]!.numero!;
  for (const p of parts) {
    waits.set(p.slug, p.deps.map((d) => (d.kind === "parte" ? `#${number(parts[d.number - 1]!)}` : d.text.split(" — ")[0]!)));
  }
  console.log(`\n✓ ${parts.length} tasks de "${parent.slug}":`);
  for (const p of parts) {
    const deps = waits.get(p.slug)!;
    console.log(`  #${number(p)} ${state[p.slug]!.titulo ?? p.title}`);
    console.log(deps.length ? `      ⛔ espera a que esté unido: ${deps.join(", ")}` : `      ▶ ya se puede correr: nexa task run ${number(p)}`);
  }
  for (const o of overlaps(parts)) {
    console.log(`  ⚠ El #${number(o.a)} y el #${number(o.b)} tocan ${o.files.slice(0, 3).join(", ")}${o.files.length > 3 ? "…" : ""}: si los corres a la vez, pueden chocar al unirse`);
  }
  rmSync(parent.dir, { recursive: true, force: true });
}

// Lo que el redactor necesita saber de las demás partes.
function partContext(part: Part, parts: Part[], parent: DraftPaths): string {
  const file = (p: Part) => `\`${join(parent.rel.dir, PARTS_DIR)}/\` (el que empieza con ${p.number}-): ${p.title}`;
  const others = parts.filter((p) => p !== part);
  return [
    "## Este encargo es parte de uno más grande",
    "",
    `Es la parte ${part.number} de ${parts.length}. Escribe solo la spec de esta parte. Los resúmenes de las demás, para que sepas dónde termina esta:`,
    "",
    ...others.map((p) => `- ${file(p)}`),
    "",
    "",
  ].join("\n");
}
