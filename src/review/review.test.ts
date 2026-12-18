import { describe, expect, it } from "vitest";
import { evaluateReview } from "./review.js";

const IDS = ["CA-1", "CA-2"];
const form = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    criterios: [
      { id: "CA-1", cumple: true, evidencia: "src/score.js:12" },
      { id: "CA-2", cumple: true, evidencia: "test 'CA-2'" },
    ],
    hallazgos: [],
    resumen: "bien",
    ...over,
  });

describe("evaluateReview: el veredicto lo calcula nexa", () => {
  it("PASA si todo cumple y nada bloquea", () => {
    const r = evaluateReview(form(), IDS);
    expect(r.valid && r.verdict).toBe("PASA");
  });

  it("una sugerencia no impide pasar", () => {
    const r = evaluateReview(form({ hallazgos: [{ gravedad: "sugerencia", problema: "nombre poco claro" }] }), IDS);
    expect(r.valid && r.verdict).toBe("PASA");
  });

  it("NO_PASA si un criterio no cumple", () => {
    const r = evaluateReview(
      form({
        criterios: [
          { id: "CA-1", cumple: true, evidencia: "x" },
          { id: "CA-2", cumple: false, evidencia: "modifica los goles" },
        ],
      }),
      IDS,
    );
    expect(r.valid && r.verdict).toBe("NO_PASA");
    expect(r.valid && r.failedCriteria.map((c) => c.id)).toEqual(["CA-2"]);
  });

  it("NO_PASA si un hallazgo bloquea, aunque todos los criterios cumplan", () => {
    const r = evaluateReview(form({ hallazgos: [{ gravedad: "bloquea", problema: "borra un test existente" }] }), IDS);
    expect(r.valid && r.verdict).toBe("NO_PASA");
  });
});

describe("evaluateReview: formularios mal llenados", () => {
  it("rechaza lo que no es JSON", () => {
    const r = evaluateReview("Todo se ve bien 👍", IDS);
    expect(!r.valid && r.problems[0]).toMatch(/no es JSON/);
  });

  it("rechaza si falta un criterio de la spec", () => {
    const r = evaluateReview(form({ criterios: [{ id: "CA-1", cumple: true, evidencia: "x" }] }), IDS);
    expect(!r.valid && r.problems).toContain("falta revisar CA-2");
  });

  it("rechaza un criterio inventado o repetido", () => {
    const r = evaluateReview(
      form({
        criterios: [
          { id: "CA-1", cumple: true, evidencia: "x" },
          { id: "CA-1", cumple: true, evidencia: "x" },
          { id: "CA-2", cumple: true, evidencia: "x" },
          { id: "CA-9", cumple: true, evidencia: "x" },
        ],
      }),
      IDS,
    );
    expect(!r.valid && r.problems.join("\n")).toMatch(/CA-9 no existe/);
    expect(!r.valid && r.problems.join("\n")).toMatch(/CA-1 aparece 2 veces/);
  });

  it("rechaza un 'cumple' sin evidencia", () => {
    const r = evaluateReview(
      form({
        criterios: [
          { id: "CA-1", cumple: true, evidencia: "  " },
          { id: "CA-2", cumple: true, evidencia: "x" },
        ],
      }),
      IDS,
    );
    expect(!r.valid && r.problems[0]).toMatch(/CA-1 no tiene evidencia/);
  });

  it("rechaza una gravedad desconocida", () => {
    const r = evaluateReview(form({ hallazgos: [{ gravedad: "grave", problema: "x" }] }), IDS);
    expect(!r.valid && r.problems[0]).toMatch(/hallazgos\.0\.gravedad/);
  });
});
