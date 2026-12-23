// Las capturas del PR: el coder las toma con las pruebas de navegador del proyecto y las deja en
// .nexa/capturas/ del worktree; nexa las revisa y las sube al PR. No van en git.
//
//   .nexa/capturas/inicio-computadora.png   una imagen por pantalla y tamaño
//   .nexa/capturas/capturas.json            [{"archivo": "...", "titulo": "..."}], en el orden en que se ven
//   .nexa/capturas/commit                   el commit en el que se tomaron (lo escribe nexa, no el coder)
//
// nexa no confía en lo que encuentre ahí: solo sube imágenes PNG o JPEG de verdad (por sus primeros
// bytes, no por el nombre), chicas, y con nombres sin rutas.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NEXA_DIR } from "./drafts.js";

export const CAPTURES_DIR = join(NEXA_DIR, "capturas");
export const MANIFEST = "capturas.json";
const COMMIT_FILE = "commit";
export const MAX_CAPTURES = 12;
export const MAX_BYTES = 5 * 1024 * 1024;

export interface Capture {
  file: string; // el nombre dentro de .nexa/capturas/
  title: string; // lo que se lee arriba de la imagen en el PR
  path: string; // la ruta completa, para subirla
}

export interface CaptureSet {
  captures: Capture[];
  commit: string | null; // el commit en el que se tomaron; null si nexa no lo anotó
  problems: string[]; // lo que se dejó fuera y por qué, para avisarlo
}

const IMAGE_NAME = /\.(png|jpe?g)$/i;

// ¿Es de verdad una imagen? Por sus primeros bytes: un archivo con nombre .png puede ser cualquier cosa.
export function imageKind(bytes: Uint8Array): "png" | "jpeg" | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return null;
}

// "inicio-computadora.png" -> "inicio computadora": el título cuando capturas.json no trae uno.
export function titleFromFile(file: string): string {
  return file.replace(IMAGE_NAME, "").replace(/[-_]+/g, " ").trim() || file;
}

// Ordena y titula las imágenes según capturas.json. Las que el archivo no menciona van al final, con
// su nombre como título. Lo que no se puede usar se anota en `problems`, sin detener nada.
export function orderCaptures(
  files: string[],
  manifestText: string | null,
): { items: { file: string; title: string }[]; problems: string[] } {
  const problems: string[] = [];
  const ordered: { file: string; title: string }[] = [];
  const available = new Set(files);

  if (manifestText !== null) {
    let entries: unknown;
    try {
      entries = JSON.parse(manifestText);
    } catch {
      entries = null;
    }
    if (!Array.isArray(entries)) {
      problems.push(`${MANIFEST} no es una lista JSON: uso los nombres de archivo como títulos`);
    } else {
      for (const e of entries) {
        const file = typeof e?.archivo === "string" ? e.archivo.trim() : "";
        const title = typeof e?.titulo === "string" ? e.titulo.trim() : "";
        if (!file || /[\\/]/.test(file) || file.startsWith(".")) {
          problems.push(`${MANIFEST} menciona "${file || "(sin archivo)"}": debe ser solo un nombre de archivo de esta carpeta`);
          continue;
        }
        if (!available.has(file)) {
          problems.push(`${MANIFEST} menciona ${file}, pero no es una imagen de la carpeta`);
          continue;
        }
        available.delete(file);
        ordered.push({ file, title: title || titleFromFile(file) });
      }
    }
  }
  for (const file of files) if (available.has(file)) ordered.push({ file, title: titleFromFile(file) });
  return { items: ordered, problems };
}

// Vacía la carpeta antes de cada intento del coder: las capturas de un intento anterior ya no valen.
// nexa la crea (y no las pruebas, que pueden correr en un contenedor) para que siempre sea tuya.
export function resetCaptures(root: string): string {
  const dir = join(root, CAPTURES_DIR);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

function imageFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && IMAGE_NAME.test(d.name))
    .map((d) => d.name)
    .sort();
}

// Al terminar el coder: anota en qué commit se tomaron (para saber después si siguen al día) y
// devuelve cuántas se pueden subir.
export function markCaptures(root: string, sha: string): number {
  const dir = join(root, CAPTURES_DIR);
  if (!imageFiles(dir).length) return 0;
  writeFileSync(join(dir, COMMIT_FILE), `${sha}\n`);
  return readCaptures(root).captures.length;
}

export function readCaptures(root: string): CaptureSet {
  const dir = join(root, CAPTURES_DIR);
  const manifestPath = join(dir, MANIFEST);
  const commitPath = join(dir, COMMIT_FILE);
  const ordered = orderCaptures(imageFiles(dir), existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : null);
  const problems = [...ordered.problems];

  const captures: Capture[] = [];
  for (const { file, title } of ordered.items) {
    const path = join(dir, file);
    if (statSync(path).size > MAX_BYTES) {
      problems.push(`${file} pesa más de ${MAX_BYTES / 1024 / 1024} MB: no la subo`);
      continue;
    }
    if (!imageKind(readFileSync(path).subarray(0, 8))) {
      problems.push(`${file} no es una imagen PNG o JPEG: no la subo`);
      continue;
    }
    if (captures.length === MAX_CAPTURES) {
      problems.push(`hay más de ${MAX_CAPTURES} capturas: solo subo las primeras ${MAX_CAPTURES}`);
      break;
    }
    captures.push({ file, title, path });
  }
  const commit = existsSync(commitPath) ? readFileSync(commitPath, "utf8").trim() || null : null;
  return { captures, commit, problems };
}
