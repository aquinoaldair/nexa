import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { draftPaths, ensureGitignored, slugify } from "./drafts.js";

describe("slugify", () => {
  it("convierte a minúsculas, sin acentos ni símbolos, con guiones", () => {
    expect(slugify("Agregar el Marcador en vivo!!")).toBe("agregar-el-marcador-en-vivo");
    expect(slugify("Transmisión: cámara #2")).toBe("transmision-camara-2");
  });

  it("se queda con máximo 6 palabras", () => {
    expect(slugify("uno dos tres cuatro cinco seis siete ocho")).toBe("uno-dos-tres-cuatro-cinco-seis");
  });
});

describe("draftPaths", () => {
  it("arma rutas dentro de .nexa/drafts/<slug>", () => {
    const p = draftPaths("/repo", "marcador");
    expect(p.spec).toBe("/repo/.nexa/drafts/marcador/spec.md");
    expect(p.rel.interview).toBe(".nexa/drafts/marcador/entrevista.md");
  });
});

describe("ensureGitignored", () => {
  const tmp = () => mkdtempSync(join(tmpdir(), "nexa-test-"));

  it("crea .gitignore si no existe", () => {
    const dir = tmp();
    expect(ensureGitignored(dir)).toBe(true);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain(".nexa/");
  });

  it("agrega la línea respetando lo que ya había", () => {
    const dir = tmp();
    writeFileSync(join(dir, ".gitignore"), "node_modules/");
    ensureGitignored(dir);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("node_modules/\n# borradores de nexa\n.nexa/\n");
  });

  it("no la duplica si ya está", () => {
    const dir = tmp();
    writeFileSync(join(dir, ".gitignore"), "dist/\n.nexa/\n");
    expect(ensureGitignored(dir)).toBe(false);
  });
});
