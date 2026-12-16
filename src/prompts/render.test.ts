import { describe, expect, it } from "vitest";
import { fillTemplate, renderPrompt } from "./render.js";
import { coderBrowserRule, plannerBrowserRule, specWriterBrowserRules } from "../spec/browser.js";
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
    const p = renderPrompt("planner", {
      idea: "agregar marcador",
      archivo_entrevista: ".nexa/drafts/x/entrevista.md",
      regla_navegador: plannerBrowserRule(),
    });
    expect(p).toContain("agregar marcador");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });

  it("spec-writer incluye el formato generado desde las reglas de check-spec", () => {
    const p = renderPrompt("spec-writer", {
      archivo_entrevista: "e.md",
      archivo_spec: "s.md",
      formato_spec: specFormatDescription(),
      reglas_navegador: specWriterBrowserRules(),
      correcciones: "",
    });
    for (const section of REQUIRED_SECTIONS) expect(p).toContain(`## ${section}`);
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });

  it("sin pruebas de navegador, lo visual va a revisión manual; con ellas, es un criterio", () => {
    const vars = (e2e?: string) => ({
      archivo_entrevista: "e.md",
      archivo_spec: "s.md",
      formato_spec: specFormatDescription(e2e),
      reglas_navegador: specWriterBrowserRules(e2e),
      correcciones: "",
    });
    const sin = renderPrompt("spec-writer", vars());
    const con = renderPrompt("spec-writer", vars("npm run e2e"));
    expect(sin).toContain("Ni las pruebas ni el inspector abren un navegador");
    expect(con).not.toContain("Ni las pruebas ni el inspector abren un navegador");
    expect(con).toContain("`npm run e2e`");
    expect(con).toMatch(/es un \*\*criterio\*\*/);

    expect(renderPrompt("planner", { idea: "x", archivo_entrevista: "e.md", regla_navegador: plannerBrowserRule("npm run e2e") })).toContain(
      "**pruebas de navegador**",
    );
  });

  it("el coder solo recibe la regla de navegador si el proyecto las tiene", () => {
    const vars = (e2e?: string) => ({
      numero: "7",
      rama: "task/7-x",
      titulo: "X",
      archivo_plano: "specs/7-x/spec.md",
      comandos: "   - test: `npm test`",
      regla_navegador: coderBrowserRule(e2e),
      regla_docker: "",
      correcciones: "",
    });
    expect(renderPrompt("coder", vars())).not.toContain("pruebas de navegador");
    const con = renderPrompt("coder", vars("npm run e2e"));
    expect(con).toContain("**pruebas de navegador**");
    expect(con).toMatch(/clases de CSS\.\n5\. Corre/);
  });
});

describe("prompt planner-edit", () => {
  it("se rellena con la entrevista y el plano", () => {
    const p = renderPrompt("planner-edit", { archivo_entrevista: "e.md", archivo_plano: "s.md", regla_navegador: plannerBrowserRule() });
    expect(p).toContain("`e.md`");
    expect(p).toContain("`s.md`");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });
});

describe("reglas del plano: criterios, pruebas y supuestos", () => {
  const writer = renderPrompt("spec-writer", {
    archivo_entrevista: "e.md",
    archivo_spec: "s.md",
    formato_spec: specFormatDescription("npm run e2e"),
    reglas_navegador: specWriterBrowserRules("npm run e2e"),
    correcciones: "",
  });
  const planner = renderPrompt("planner", { idea: "x", archivo_entrevista: "e.md", regla_navegador: plannerBrowserRule() });

  it("el dibujante: un criterio por comportamiento, en la prueba más barata", () => {
    expect(writer).toContain("**uno por cada comportamiento**");
    expect(writer).toContain("**la prueba más barata que lo demuestre**");
    expect(writer).toContain("Si algo pasa igual en escritorio y en celular, es un solo criterio.");
  });

  it("el dibujante: en Supuestos solo decisiones que alguien podría querer cambiar", () => {
    expect(writer).toContain("**solo decisiones que alguien podría querer cambiar**");
    expect(writer).toContain('van en "Contexto del código"');
  });

  it("el entrevistador habla de resultados, no de archivos ni herramientas de prueba", () => {
    expect(planner).toContain("Habla de **resultados**, no de cómo se prueban");
    expect(planner).toContain("sin archivos de prueba ni herramientas");
  });
});
