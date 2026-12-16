import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { projectView } from "../project/detect.js";
import { RECIPES } from "./index.js";

const here = dirname(fileURLToPath(import.meta.url));
const recipeFiles = readdirSync(here).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

// Lo que una receta no puede usar: correr comandos, leer fuera del proyecto, la red, código dinámico.
// (No cuenta como propiedad: `composer.require` es la clave del composer.json.)
const FORBIDDEN = /(?<![.\w])(process|fetch|require|eval|Function|globalThis|XMLHttpRequest|WebSocket)\b|\bimport\s*\(/;

describe("recetas: son puras", () => {
  it.each(recipeFiles)("%s solo importa de esta carpeta", (file) => {
    const src = readFileSync(join(here, file), "utf8");
    const imports = [...src.matchAll(/^\s*(?:import|export)[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]!);
    for (const spec of imports) expect(spec, `${file} importa "${spec}"`).toMatch(/^\.\/[\w-]+\.js$/);
  });

  it.each(recipeFiles)("%s no usa process, fetch, require ni eval", (file) => {
    // Sin comentarios ni textos: ahí sí pueden aparecer esas palabras ("cargo fetch").
    // De izquierda a derecha, para que un // dentro de un texto o una comilla dentro de un
    // comentario no confundan.
    const code = readFileSync(join(here, file), "utf8").replace(
      /\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g,
      (m) => (m.startsWith("//") ? "" : '""'),
    );
    expect(code.match(FORBIDDEN)?.[0], file).toBeUndefined();
  });

  it("cada receta tiene un id único y sabe algo (detectar o reinstalar)", () => {
    const ids = RECIPES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RECIPES) expect(r.detect || r.installer, r.id).toBeTruthy();
  });
});

describe("recetas: la vista del proyecto no sale de la carpeta", () => {
  const outside = mkdtempSync(join(tmpdir(), "nexa-fuera-"));
  writeFileSync(join(outside, "secreto.txt"), "no");
  const root = mkdtempSync(join(outside, "proyecto-"));
  writeFileSync(join(root, "composer.json"), "{}");
  const p = projectView(root);

  it("lee lo de adentro", () => {
    expect(p.has("composer.json")).toBe(true);
    expect(p.json("composer.json")).toEqual({});
  });

  it("una ruta con .. o absoluta es como si no existiera", () => {
    expect(p.has("../secreto.txt")).toBe(false);
    expect(p.text("../secreto.txt")).toBe("");
    expect(p.text("sub/../../secreto.txt")).toBe("");
    expect(p.has(join(outside, "secreto.txt"))).toBe(false);
    expect(p.text(join(outside, "secreto.txt"))).toBe("");
  });
});
