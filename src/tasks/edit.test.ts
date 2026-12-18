import { describe, expect, it } from "vitest";
import { changesOutside, editBlocker } from "./edit.js";

describe("editBlocker", () => {
  it("sin PR o con el PR abierto, se puede editar", () => {
    expect(editBlocker(5, null)).toBeNull();
    expect(editBlocker(5, { number: 6, state: "OPEN", headSha: "x" })).toBeNull();
  });
  it("con el PR unido, lo que sigue es un task nuevo", () => {
    expect(editBlocker(5, { number: 6, state: "MERGED", headSha: "x" })).toContain("task nuevo");
  });
  it("con el PR cerrado sin unir, hay que reabrirlo o limpiarlo", () => {
    expect(editBlocker(5, { number: 6, state: "CLOSED", headSha: "x" })).toContain("nexa task clean 5");
  });
});

describe("changesOutside", () => {
  it("ignora los cambios de la spec y la entrevista, y avisa del resto", () => {
    const status = [" M specs/5-pruebas/entrevista.md", "?? specs/5-pruebas/spec.md", " M routes/web.php", "?? notas.txt"];
    expect(changesOutside(status, "specs/5-pruebas")).toEqual([" M routes/web.php", "?? notas.txt"]);
  });
  it("funciona aunque el primer renglón haya perdido su espacio inicial", () => {
    expect(changesOutside(["M specs/5-pruebas/entrevista.md", " M app.js"], "specs/5-pruebas")).toEqual([" M app.js"]);
  });
});

describe("editBlocker en GitLab", () => {
  it("dice MR en vez de PR", () => {
    expect(editBlocker(2, { number: 5, state: "MERGED", headSha: "x" }, "MR")).toMatch(/^El MR #5 del task #2 ya se unió/);
  });
});
