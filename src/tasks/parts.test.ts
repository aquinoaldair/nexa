import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { draftPaths } from "./drafts.js";
import { createPartDraft, noteOpened, overlaps, readParts, readState, saveState } from "./parts.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const part = (title: string, deps = "Ninguna", files = "") => `# Resumen de la entrevista: ${title}\n\n## Problema\nx\n\n## Depende de\n${deps}\n\n## Archivos relevantes\n${files}\n`;
function setup(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "nexa-partes-"));
  dirs.push(root);
  const draft = draftPaths(root, "pagos");
  mkdirSync(join(draft.dir, "partes"), { recursive: true });
  for (const [f, t] of Object.entries(files)) writeFileSync(join(draft.dir, "partes", f), t);
  return { root, draft };
}

describe("readParts", () => {
  it("las lee en orden numérico, con su título y sus dependencias", () => {
    const files = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i + 1}-p${i + 1}.md`, part(`P${i + 1}`, i ? "- Parte 1" : "Ninguna")]));
    const parts = readParts(setup(files).draft);
    expect(parts.map((p) => p.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(parts[9]).toMatchObject({ slug: "p10", title: "P10", deps: [{ kind: "parte", number: 1 }] });
  });

  it("rechaza lo que dejaría el orden o una dependencia en duda", () => {
    const bad = (files: Record<string, string>) => () => readParts(setup(files).draft);
    expect(bad({ "1-a.md": part("A") })).toThrow("solo hay una parte");
    expect(bad({ "1-a.md": part("A"), "3-b.md": part("B") })).toThrow("sin saltos");
    expect(bad({ "1-a.md": part("A", "- Parte 2"), "2-b.md": part("B") })).toThrow("una anterior");
    expect(bad({ "1-a.md": part("A"), "2-a.md": part("B") })).toThrow("mismo nombre");
    expect(bad({ "1-a.md": part("A"), "2-pagos.md": part("B") })).toThrow("igual que el trabajo completo");
    expect(bad({ "1-a.md": part("A"), "2-b.md": part("B", "- la primera") })).toThrow('"la primera"');
  });
});

it("al abrirse una parte, las que dependen de ella pasan a decir su número", () => {
  const { root, draft } = setup({ "1-a.md": part("A"), "2-b.md": part("B", "- Parte 1\n- MR !45") });
  const parts = readParts(draft);
  const b = createPartDraft(root, parts[1]!, parts, draft, {});
  saveState(draft, { a: { huella: "h", aprobada: true } });
  expect(readFileSync(b.interview, "utf8")).toContain("- Borrador a — A\n- MR !45");
  expect(readFileSync(b.interview, "utf8")).toContain("Parte 2 de 2 de «pagos»");
  noteOpened(root, "a", 12, "Título $& final");
  expect(readFileSync(b.interview, "utf8")).toContain("- Task #12 — Título $& final\n- MR !45");
  expect(readState(draft)).toEqual({ a: { huella: "h", aprobada: true, numero: 12, titulo: "Título $& final" } });
});

it("avisa de archivos en común solo entre partes que se pueden correr a la vez", () => {
  const { draft } = setup({
    "1-a.md": part("A", "Ninguna", "- `src/pagos.ts`: aquí"),
    "2-b.md": part("B", "- Parte 1", "- `src/pagos.ts` y src/correo.ts"),
    "3-c.md": part("C", "- Parte 2", "- `src/pagos.ts`"),
    "4-d.md": part("D", "- Parte 1", "- src/correo.ts, src/otro.ts"),
  });
  expect(overlaps(readParts(draft)).map((o) => [o.a.number, o.b.number, o.files])).toEqual([[2, 4, ["src/correo.ts"]]]);
});
