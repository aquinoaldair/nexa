import { describe, expect, it } from "vitest";
import { fillTemplate, renderPrompt } from "./render.js";
import { specFormatDescription } from "../spec/format.js";
import { REQUIRED_SECTIONS } from "../spec/check.js";

describe("fillTemplate", () => {
  it("rellena los huecos", () => {
    expect(fillTemplate("t", "Hola {{nombre}}, idea: {{idea}}", { nombre: "Ana", idea: "x" })).toBe("Hola Ana, idea: x");
  });

  it("falla si falta un valor", () => {
    expect(() => fillTemplate("t", "Hola {{nombre}}", {})).toThrow(/faltan valores para: nombre/);
  });

  it("falla si sobra un valor (typo)", () => {
    expect(() => fillTemplate("t", "Hola {{nombre}}", { nombre: "Ana", nombr: "x" })).toThrow(/no usa estos valores: nombr/);
  });

  it("no vuelve a reemplazar huecos que vienen dentro de un valor", () => {
    expect(fillTemplate("t", "Idea: {{idea}}", { idea: "usar {{idea}} literal" })).toBe("Idea: usar {{idea}} literal");
  });
});

// Estos tests protegen el contrato entre el código y los archivos de prompts/.
describe("prompts reales", () => {
  it("planner se rellena con idea y archivo_entrevista", () => {
    const p = renderPrompt("planner", { idea: "agregar marcador", archivo_entrevista: ".nexa/drafts/x/entrevista.md" });
    expect(p).toContain("agregar marcador");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });

  it("spec-writer incluye el formato generado desde las reglas de check-spec", () => {
    const p = renderPrompt("spec-writer", {
      archivo_entrevista: "e.md",
      archivo_spec: "s.md",
      formato_spec: specFormatDescription(),
      correcciones: "",
    });
    for (const section of REQUIRED_SECTIONS) expect(p).toContain(`## ${section}`);
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });
});

describe("prompt planner-edit", () => {
  it("se rellena con la entrevista y el plano", () => {
    const p = renderPrompt("planner-edit", { archivo_entrevista: "e.md", archivo_plano: "s.md" });
    expect(p).toContain("`e.md`");
    expect(p).toContain("`s.md`");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });
});
