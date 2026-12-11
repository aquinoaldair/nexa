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
});
