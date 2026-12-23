import { describe, expect, it } from "vitest";
import { fillTemplate, renderPrompt } from "./render.js";
import { coderBrowserRule, coderCapturesRule, ONLY_NEW_LOOK, plannerBrowserRule, specWriterBrowserRules } from "../spec/browser.js";
import { chatClosing, drawCommand, editClosing, terminalClosing } from "../tasks/interview.js";
import { profileSection, specWriterProfileRule, UNCONFIRMED } from "../tasks/profile.js";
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
      archivo_entrevista: ".nexa/drafts/x/entrevista.md", division: "",
      perfil: profileSection("dev"),
      regla_navegador: plannerBrowserRule(),
      cierre: terminalClosing(".nexa/drafts/x/entrevista.md"),
    });
    expect(p).toContain("agregar marcador");
    expect(p).toContain('"Listo, el resumen quedó en .nexa/drafts/x/entrevista.md. Cierra esta sesión (por ejemplo con /exit)');
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });

  it("planner en el chat: la misma guía, pero al final nexa escribe la spec y abre el task, sin preguntar", () => {
    const file = "/repo/.nexa/drafts/agregar-marcador/entrevista.md";
    const p = renderPrompt("planner", {
      idea: "agregar marcador",
      archivo_entrevista: file, division: "",
      perfil: profileSection("dev"),
      regla_navegador: plannerBrowserRule(),
      cierre: chatClosing(file, "agregar-marcador", "agregar marcador"),
    });
    expect(p).toContain("## Cómo entrevistar");
    expect(p).toContain(`\`${file}\``);
    expect(p).toContain(drawCommand("agregar-marcador", "agregar marcador"));
    expect(p).toContain("crea el issue, la rama y el worktree");
    expect(p).toContain("nexa task edit <número>");
    expect(p).not.toContain("nexa task open");
    expect(p).not.toContain("pregúntale si lo abre");
    expect(p).not.toContain("/exit");
  });

  it("con profile: product, la entrevista habla de la tarea y no del código", () => {
    const vars = (perfil: string) => ({ idea: "x", archivo_entrevista: "e.md", division: "", perfil, regla_navegador: plannerBrowserRule(), cierre: "" });
    const dev = renderPrompt("planner", vars(profileSection("dev")));
    const product = renderPrompt("planner", vars(profileSection("product")));
    // dev: la guía de siempre, sin la sección ni líneas de más.
    expect(dev).not.toContain("## Con quién hablas");
    expect(dev).toContain("dilo y sigue.\n\n## Cómo entrevistar");
    // product: la sección va antes de "Cómo entrevistar" y le quita las decisiones técnicas.
    expect(product).toContain("La persona no programa");
    expect(product).toContain("Sin términos técnicos");
    expect(product).toContain(`anótalo en "Decisiones tomadas" con la marca "${UNCONFIRMED}"`);
    expect(product.indexOf("## Con quién hablas")).toBeLessThan(product.indexOf("## Cómo entrevistar"));
    expect(product).toContain("ni se los menciones.\n\n## Cómo entrevistar");
    const edit = renderPrompt("planner-edit", { archivo_entrevista: "e.md", division: "", archivo_spec: "s.md", perfil: profileSection("product"), regla_navegador: plannerBrowserRule(), cierre: editClosing("e.md") });
    expect(edit.indexOf("## Con quién hablas")).toBeLessThan(edit.indexOf("## Cómo platicar"));
  });

  it("con profile: product, lo que el entrevistador decidió solo llega a Supuestos, con la misma marca", () => {
    const writer = (regla_perfil: string) =>
      renderPrompt("spec-writer", {
        archivo_entrevista: "e.md",
        archivo_spec: "s.md", contexto: "",
        formato_spec: specFormatDescription(),
        reglas_navegador: specWriterBrowserRules(),
        regla_perfil,
        correcciones: "",
      });
    const dev = writer(specWriterProfileRule("dev"));
    const product = writer(specWriterProfileRule("product"));
    // dev: el redactor de siempre, sin líneas de más.
    expect(dev).not.toContain(UNCONFIRMED);
    expect(dev).toContain('ya dicen "Qué debe hacer" o los criterios.\n- Escribe en español');
    // product: la regla va después de las de Supuestos, y entrevistador y redactor usan la misma marca.
    expect(product).toContain(`van marcadas "${UNCONFIRMED}" en el resumen: ponlas todas en "Supuestos"`);
    expect(product).toMatch(/ya está acordado\.\n- Escribe en español/);
    expect(profileSection("product")).toContain(`con la marca "${UNCONFIRMED}"`);
  });

  it("con profile: product, el chat cuenta la spec sin tecnicismos y abrirlo es crear el issue", () => {
    const closing = chatClosing("/repo/e.md", "filtro", "filtro", "product");
    expect(closing).toContain("en palabras sencillas y sin tecnicismos");
    expect(closing).toContain("crea el issue y sube la rama con la spec, para que lo tome quien programa");
    expect(closing).toContain("quien programa lo corre con `nexa task run <número>`");
  });

  it("spec-writer incluye el formato generado desde las reglas de check-spec", () => {
    const p = renderPrompt("spec-writer", {
      archivo_entrevista: "e.md",
      archivo_spec: "s.md", contexto: "",
      formato_spec: specFormatDescription(),
      reglas_navegador: specWriterBrowserRules(),
      regla_perfil: "",
      correcciones: "",
    });
    for (const section of REQUIRED_SECTIONS) expect(p).toContain(`## ${section}`);
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });

  it("sin pruebas de navegador, lo visual va a revisión manual; con ellas, es un criterio", () => {
    const vars = (e2e?: string) => ({
      archivo_entrevista: "e.md",
      archivo_spec: "s.md", contexto: "",
      formato_spec: specFormatDescription(e2e),
      reglas_navegador: specWriterBrowserRules(e2e),
      regla_perfil: "",
      correcciones: "",
    });
    const sin = renderPrompt("spec-writer", vars());
    const con = renderPrompt("spec-writer", vars("npm run e2e"));
    expect(sin).toContain("Ni las pruebas ni el revisor abren un navegador");
    expect(con).not.toContain("Ni las pruebas ni el revisor abren un navegador");
    expect(con).toContain("`npm run e2e`");
    expect(con).toMatch(/es un \*\*criterio\*\*/);

    expect(renderPrompt("planner", { idea: "x", archivo_entrevista: "e.md", division: "", perfil: "", regla_navegador: plannerBrowserRule("npm run e2e"), cierre: "" })).toContain(
      "**pruebas de navegador**",
    );
  });

  it("el coder solo recibe la regla de navegador si el proyecto las tiene", () => {
    const vars = (e2e?: string) => ({
      numero: "7",
      rama: "task/7-x",
      titulo: "X",
      archivo_spec: "specs/7-x/spec.md",
      comandos: "   - test: `npm test`",
      regla_navegador: coderBrowserRule(e2e),
      regla_docker: "",
      regla_capturas: "",
      excepcion_capturas: "",
      correcciones: "",
    });
    expect(renderPrompt("coder", vars())).not.toContain("pruebas de navegador");
    const con = renderPrompt("coder", vars("npm run e2e"));
    expect(con).toContain("**pruebas de navegador**");
    expect(con).toMatch(/clases de CSS\.\n5\. Corre/);
    expect(con).toContain("- No toques la carpeta `.nexa/`.");
  });

  it("el coder toma capturas solo si la spec las pide y hay pruebas de navegador", () => {
    const vars = (requested: boolean, e2e?: string) => {
      const c = coderCapturesRule(requested, e2e, "/w/7-x/.nexa/capturas");
      return {
        numero: "7",
        rama: "task/7-x",
        titulo: "X",
        archivo_spec: "specs/7-x/spec.md",
        comandos: "   - test: `npm test`",
        regla_navegador: coderBrowserRule(e2e),
        regla_docker: "",
        regla_capturas: c.rule,
        excepcion_capturas: c.exception,
        correcciones: "",
      };
    };
    expect(renderPrompt("coder", vars(true))).not.toContain("Capturas");
    expect(renderPrompt("coder", vars(false, "npm run e2e"))).not.toContain("Capturas");
    const con = renderPrompt("coder", vars(true, "npm run e2e"));
    expect(con).toContain("**Capturas para el PR.**");
    expect(con).toContain("`/w/7-x/.nexa/capturas`");
    expect(con).toContain("capturas.json");
    expect(con).toContain("(1280×800)");
    expect(con).toMatch(/limpio\)\.\n {3}- \*\*Capturas para el PR/);
    expect(con).toMatch(/limpio\.\n7\. Al terminar/);
    expect(con).toContain("- No toques la carpeta `.nexa/`, salvo la carpeta de las capturas.");
  });
});

describe("prompt planner-edit", () => {
  it("se rellena con la entrevista y la spec", () => {
    const p = renderPrompt("planner-edit", { archivo_entrevista: "e.md", division: "", archivo_spec: "s.md", perfil: "", regla_navegador: plannerBrowserRule(), cierre: editClosing("e.md") });
    expect(p).toContain("`e.md`");
    expect(p).toContain("`s.md`");
    expect(p).not.toMatch(/\{\{\w+\}\}/);
  });
});

describe("reglas de la spec: criterios, pruebas y supuestos", () => {
  const writer = renderPrompt("spec-writer", {
    archivo_entrevista: "e.md",
    archivo_spec: "s.md", contexto: "",
    formato_spec: specFormatDescription("npm run e2e"),
    reglas_navegador: specWriterBrowserRules("npm run e2e"),
    regla_perfil: "",
    correcciones: "",
  });
  const planner = renderPrompt("planner", { idea: "x", archivo_entrevista: "e.md", division: "", perfil: "", regla_navegador: plannerBrowserRule(), cierre: "" });

  it("el redactor: un criterio por comportamiento, en la prueba más barata", () => {
    expect(writer).toContain("**uno por cada comportamiento**");
    expect(writer).toContain("**la prueba más barata que lo demuestre**");
    expect(writer).toContain("Si algo pasa igual en escritorio y en celular, es un solo criterio.");
  });

  it("el redactor: en Supuestos solo decisiones que alguien podría querer cambiar", () => {
    expect(writer).toContain("**solo decisiones que alguien podría querer cambiar**");
    expect(writer).toContain('van en "Contexto del código"');
  });

  it("el entrevistador habla de resultados, no de archivos ni herramientas de prueba", () => {
    expect(planner).toContain("Habla de **resultados**, no de cómo se prueban");
    expect(planner).toContain("sin archivos de prueba ni herramientas");
  });
});

describe("el comando que escribe la spec y abre el task, en el chat", () => {
  it("lleva el nombre del borrador y la idea entre comillas", () => {
    expect(drawCommand("filtro", "filtrar por fecha")).toBe("nexa task new --slug filtro --reuse-interview 'filtrar por fecha'");
  });
});

describe("task new --chat --no-open", () => {
  it("la guía conserva --no-open y no habla de abrir el task", () => {
    for (const profile of ["dev", "product"] as const) {
      const c = chatClosing("/r/e.md", "filtro", "filtro 'por' fecha; $(x)", profile, false);
      expect(c).toContain(`nexa task new --slug filtro --reuse-interview --no-open 'filtro '\\''por'\\'' fecha; $(x)'`);
      expect(c).toContain("nexa task open filtro");
      expect(c).not.toContain("nexa task run");
      expect(c).not.toContain("abre el task:");
    }
    expect(chatClosing("/r/e.md", "filtro", "filtro")).not.toContain("--no-open");
  });
});

describe("revisión manual: solo cuando el cambio toca cómo se ve algo", () => {
  it("el entrevistador, el redactor y el formato de la spec lo dicen igual, con y sin pruebas de navegador", () => {
    for (const e2e of [undefined, "npm run e2e"]) {
      expect(plannerBrowserRule(e2e)).toContain(ONLY_NEW_LOOK);
      expect(specWriterBrowserRules(e2e)).toContain(ONLY_NEW_LOOK);
      expect(specFormatDescription(e2e).replace(/\s+/g, " ")).toContain("si solo cambia qué datos aparecen en algo que ya se ve bien, no va");
    }
    expect(ONLY_NEW_LOOK).toContain("una X en una casilla que ya está en el documento");
    expect(specWriterBrowserRules()).toContain('Si el resumen trae una así, no la pongas y dilo en una línea en "Supuestos".');
  });
});

describe("capturas en la spec", () => {
  it("el formato y el redactor las piden solo si hay pruebas de navegador", () => {
    const con = specFormatDescription("npm run e2e");
    expect(con).toContain("## Revisión manual\n## Capturas\n```");
    expect(con).toContain('Opcional: "Capturas"');
    expect(con).toContain("(1280×800)");
    const sin = specFormatDescription();
    expect(sin).not.toContain("Capturas");

    expect(specWriterBrowserRules("npm run e2e")).toMatch(/"## Capturas": solo cuando el cambio crea o modifica cómo se ve algo/);
    expect(specWriterBrowserRules()).not.toContain("Capturas");
  });
});
