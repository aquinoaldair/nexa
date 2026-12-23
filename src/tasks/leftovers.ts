// Los cambios sin commit de un worktree antes de correr: ¿son tuyos o los dejó el coder?
//
// Al terminar una corrida (bien, mal o con Ctrl+C), nexa anota cómo quedó lo que no tiene commit. La
// siguiente compara: si está exactamente igual, lo dejó el coder y se retoma solo. Si cambió algo, o si
// nadie lo anotó, puede ser trabajo tuyo: nexa se detiene antes de tocar nada.

import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { NexaError } from "../errors.js";
import { NEXA_DIR } from "./drafts.js";

const NOTE = join(NEXA_DIR, "run", "sin-commit");

// Una huella de lo que no tiene commit: qué archivos, en qué estado y con qué contenido.
function uncommitted(root: string): { files: string[]; hash: string } | null {
  const out = execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--no-renames", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const entries = out.split("\0").filter(Boolean);
  if (!entries.length) return null;
  const h = createHash("sha256");
  for (const e of entries) {
    h.update(`${e}\0`);
    const path = join(root, e.slice(3));
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) h.update(readlinkSync(path));
    else if (stat?.isFile()) h.update(readFileSync(path));
    h.update("\0");
  }
  return { files: entries.map((e) => e.slice(3)), hash: h.digest("hex") };
}

// Al terminar una corrida: lo que quedó sin commit es del coder.
export function noteLeftovers(root: string): void {
  const now = uncommitted(root);
  const note = join(root, NOTE);
  if (!now) return rmSync(note, { force: true });
  mkdirSync(join(root, NEXA_DIR, "run"), { recursive: true });
  writeFileSync(note, now.hash);
}

// Antes de empezar: los archivos que dejó el coder (o ninguno), o un error si pueden ser tuyos.
// Un cambio en specs/ nunca se retoma: la spec es el contrato y solo la cambias tú.
export function checkLeftovers(root: string, number: number): string[] {
  const now = uncommitted(root);
  if (!now) return [];
  const note = join(root, NOTE);
  const same = existsSync(note) && readFileSync(note, "utf8").trim() === now.hash;
  if (same && !now.files.some((f) => f.startsWith("specs/"))) return now.files;
  const shown = now.files.slice(0, 15).map((f) => `    ${f}`);
  if (now.files.length > shown.length) shown.push(`    … y ${now.files.length - shown.length} más`);
  throw new NexaError(
    `El worktree del task #${number} tiene cambios sin commit que pueden ser tuyos. No empecé, y no los toqué:\n` +
      `${shown.join("\n")}\n` +
      `  Haz commit si son parte del task, o muévelos o descártalos si no. Después: nexa task run ${number}\n` +
      `  Carpeta: ${root}`,
  );
}
