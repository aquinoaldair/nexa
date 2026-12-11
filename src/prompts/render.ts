// Cargar un prompt de la carpeta prompts/ y rellenar sus huecos {{nombre}}.
//
// Es estricto a propósito:
//   - si el prompt tiene un hueco que no recibió valor  -> error (la IA vería "{{idea}}" literal)
//   - si se pasa un valor que el prompt no usa          -> error (casi siempre es un typo)
// Así un error entre el código y los archivos de prompts se detecta al instante, no por una IA confundida.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NexaError } from "../errors.js";

// La carpeta prompts/ está en la raíz del paquete. Funciona igual desde src/ (tests) y dist/ (CLI).
const PROMPTS_DIR = fileURLToPath(new URL("../../prompts/", import.meta.url));

const HOLE = /\{\{(\w+)\}\}/g;

export function fillTemplate(name: string, template: string, vars: Record<string, string>): string {
  const holes = new Set([...template.matchAll(HOLE)].map((m) => m[1]));

  const missing = [...holes].filter((h) => !(h in vars));
  if (missing.length) throw new NexaError(`Al prompt "${name}" le faltan valores para: ${missing.join(", ")}`);

  const unused = Object.keys(vars).filter((k) => !holes.has(k));
  if (unused.length) throw new NexaError(`El prompt "${name}" no usa estos valores: ${unused.join(", ")}`);

  // Una sola pasada: si un valor contiene "{{algo}}", no se vuelve a reemplazar.
  return template.replace(HOLE, (_m, key: string) => vars[key]);
}

export function renderPrompt(name: string, vars: Record<string, string>): string {
  const template = readFileSync(`${PROMPTS_DIR}${name}.md`, "utf8");
  return fillTemplate(name, template, vars);
}
