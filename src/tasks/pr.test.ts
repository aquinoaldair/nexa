import { describe, expect, it } from "vitest";
import { evaluateReview } from "../review/review.js";
import { prBody, prTitle, prType } from "./pr.js";

describe("prType", () => {
  it("feat pesa más que fix y que el plano", () => {
    expect(prType(["docs(spec): plano del task #1", "feat(score): agregar getLeader", "fix(score): empate"])).toBe("feat");
  });
  it("si solo hay fixes, es fix", () => {
    expect(prType(["docs(spec): plano", "fix: algo"])).toBe("fix");
  });
  it("las pruebas que acompañan un cambio no le ganan al cambio", () => {
    expect(prType(["docs(spec): plano del task #3", "chore(npm): fijar el nombre", "test(npm): pruebas"])).toBe("chore");
    expect(prType(["docs(spec): plano", "build(deps): agregar vue", "test: pruebas"])).toBe("build");
  });
  it("si el PR es solo de pruebas, es test", () => {
    expect(prType(["docs(spec): plano", "test(inertia): pruebas de comportamiento"])).toBe("test");
  });
  it("sin tipos reconocibles, chore", () => {
    expect(prType([])).toBe("chore");
  });
});

describe("prTitle", () => {
  it("tipo + título del plano con minúscula inicial", () => {
    expect(prTitle(["feat: x"], "Agregar `getLeader(score)`")).toBe("feat: agregar `getLeader(score)`");
  });
});

describe("prBody", () => {
  const ev = evaluateReview(
    JSON.stringify({
      criterios: [{ id: "CA-1", cumple: true, evidencia: "src/a.js:3 | test 'CA-1'" }],
      hallazgos: [{ gravedad: "sugerencia", archivo: "test/a.js", linea: 4, problema: "comparar todo", como_arreglar: "deepEqual" }],
      resumen: "Bien\nhecho",
    }),
    ["CA-1"],
  );
  if (!ev.valid) throw new Error("formulario de prueba inválido");
  const body = prBody({
    issue: 1,
    specUrl: "https://github.com/a/b/blob/task/1-x/specs/1-x/spec.md",
    sha: "8346741abcdef",
    review: ev,
    checks: [
      { name: "test", ok: true, detail: "npm test · 0.4s" },
      { name: "build", ok: true, skipped: true, detail: "no configurado" },
    ],
  });

  it("cierra el issue y enlaza el plano", () => {
    expect(body.startsWith("Closes #1\n")).toBe(true);
    expect(body).toContain("(https://github.com/a/b/blob/task/1-x/specs/1-x/spec.md)");
  });
  it("incluye la tabla del inspector sin romper columnas", () => {
    expect(body).toContain("| ✅ | CA-1 | src/a.js:3 \\| test 'CA-1' |");
    expect(body).toContain("> Bien hecho");
  });
  it("incluye sugerencias y control de calidad", () => {
    expect(body).toContain("- `test/a.js:4` · comparar todo → deepEqual");
    expect(body).toContain("- ✅ **test** — npm test · 0.4s");
    expect(body).toContain("- · **build** — no configurado");
    expect(body).toContain("commit 8346741");
  });
  it("sin revisión manual, no agrega esa sección", () => {
    expect(body).not.toContain("Revisión manual");
  });
  it("pone la revisión manual del plano como lista de pendientes para ti", () => {
    const withManual = prBody({
      issue: 1,
      specUrl: "u",
      sha: "8346741abcdef",
      review: ev,
      checks: [],
      manualChecks: ["Abrir /inertia y ver el título", "La consola sin errores"],
    });
    expect(withManual).toContain("## Revisión manual (para ti)");
    expect(withManual).toContain("- [ ] Abrir /inertia y ver el título\n- [ ] La consola sin errores");
  });
  it("el aviso de dependencias va primero en la revisión manual, aunque el plano no tenga", () => {
    const withDeps = prBody({ issue: 1, specUrl: "u", sha: "8346741abcdef", review: ev, checks: [], dependencyNotice: "Este PR cambia dependencias" });
    expect(withDeps).toContain("## Revisión manual (para ti)");
    expect(withDeps).toContain("- [ ] Este PR cambia dependencias");
    const both = prBody({ issue: 1, specUrl: "u", sha: "s", review: ev, checks: [], manualChecks: ["Ver la página"], dependencyNotice: "Deps" });
    expect(both).toContain("- [ ] Deps\n- [ ] Ver la página");
  });

  it("sin pruebas configuradas, lo dice arriba, antes de que alguien una el PR", () => {
    expect(body).not.toContain("Sin pruebas automáticas");
    const sinPruebas = prBody({
      issue: 1, specUrl: "u", sha: "s", review: ev,
      checks: [{ name: "test", ok: true, skipped: true, detail: "no configurado en .nexa.yml" }],
    });
    expect(sinPruebas).toContain("> ⚠️ **Sin pruebas automáticas:** nadie corrió este código, solo lo revisó la IA");
    expect(sinPruebas.indexOf("Sin pruebas")).toBeLessThan(sinPruebas.indexOf("## Inspector"));
  });

  it("con revisiones manuales y sin navegador, dice que e2e las haría nexa", () => {
    const e2eOff = [{ name: "e2e", ok: true, skipped: true, detail: "no configurado en .nexa.yml" }];
    const con = prBody({ issue: 1, specUrl: "u", sha: "s", review: ev, checks: e2eOff, manualChecks: ["Ver la página"] });
    expect(con).toContain("Con pruebas de navegador (`e2e:` en .nexa.yml), nexa comprobaría");
    const sinManual = prBody({ issue: 1, specUrl: "u", sha: "s", review: ev, checks: e2eOff, dependencyNotice: "Deps" });
    expect(sinManual).not.toContain("Con pruebas de navegador");
  });
});
