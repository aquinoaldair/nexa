import { describe, expect, it } from "vitest";
import { evaluateReview } from "../review/review.js";
import { feedbackFromCheck, feedbackFromReview, feedbackFromTimeout } from "./feedback.js";

describe("feedbackFromCheck", () => {
  it("incluye solo las revisiones que fallaron, con su detalle", () => {
    const fb = feedbackFromCheck([
      { name: "Worktree limpio", ok: true, detail: "todo está en commits" },
      { name: "Commits convencionales", ok: false, detail: 'no cumplen "tipo: descripción":\n  abc123 agregar resta' },
      { name: "test", ok: false, skipped: true, detail: "no se corrió" },
    ]);
    expect(fb).toContain("### ✗ Commits convencionales");
    expect(fb).toContain("abc123 agregar resta");
    expect(fb).not.toContain("Worktree limpio");
    expect(fb).not.toContain("no se corrió");
    expect(fb).toContain("No empieces de cero");
  });
});

describe("feedbackFromReview", () => {
  it("incluye criterios sin cumplir y hallazgos que bloquean, no las sugerencias", () => {
    const ev = evaluateReview(
      JSON.stringify({
        criterios: [
          { id: "CA-1", cumple: true, evidencia: "ok" },
          { id: "CA-2", cumple: false, evidencia: "permite goles negativos" },
        ],
        hallazgos: [
          { gravedad: "bloquea", archivo: "src/score.js", linea: 9, problema: "baja de cero", como_arreglar: "usar Math.max" },
          { gravedad: "sugerencia", problema: "nombre poco claro" },
        ],
        resumen: "casi",
      }),
      ["CA-1", "CA-2"],
    );
    if (!ev.valid) throw new Error("formulario de prueba inválido");
    const fb = feedbackFromReview(ev);
    expect(fb).toContain("**CA-2**: permite goles negativos");
    expect(fb).toContain("`src/score.js:9`: baja de cero");
    expect(fb).toContain("Cómo arreglarlo: usar Math.max");
    expect(fb).not.toContain("CA-1");
    expect(fb).not.toContain("nombre poco claro");
  });
});

describe("feedbackFromTimeout", () => {
  it("dice el límite y pide commits seguidos", () => {
    expect(feedbackFromTimeout(15)).toMatch(/15 minutos[\s\S]*commit seguido/);
  });
});
