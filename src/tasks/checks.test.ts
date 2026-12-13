import { describe, expect, it } from "vitest";
import { failureSummary, isConventional, parseMergeTreeConflicts, parseTaskBranch, stripAnsi, tail } from "./checks.js";

describe("isConventional", () => {
  it.each([
    "feat: agregar getLeader",
    "fix(score): no bajar de cero",
    "docs(spec): plano del task #1",
    "feat!: cambio que rompe compatibilidad",
    "chore(deps): actualizar vitest",
  ])("acepta %s", (s) => expect(isConventional(s)).toBe(true));

  it.each([
    "inicio",
    "Agregar getLeader",
    "feat agregar getLeader", // faltan los dos puntos
    "feature: agregar", // tipo no válido
    "feat:sin espacio",
    "Feat: mayúscula",
  ])("rechaza %s", (s) => expect(isConventional(s)).toBe(false));
});

describe("parseTaskBranch", () => {
  it("saca número y nombre de una rama de task", () => {
    expect(parseTaskBranch("task/1-mostrar-quien-va-ganando")).toEqual({ number: 1, slug: "mostrar-quien-va-ganando" });
  });

  it("devuelve null si no es rama de task", () => {
    expect(parseTaskBranch("main")).toBeNull();
    expect(parseTaskBranch("feature/algo")).toBeNull();
  });
});

describe("parseMergeTreeConflicts", () => {
  it("sin choques no hay archivos", () => {
    expect(parseMergeTreeConflicts("4b825dc642cb6eb9a060e54bf8d69288fbee4904\n")).toEqual([]);
  });

  it("con choques devuelve los archivos, sin los mensajes", () => {
    const out = "abc123\nsrc/score.js\npackage.json\n\nAuto-merging src/score.js\nCONFLICT (content): ...\n";
    expect(parseMergeTreeConflicts(out)).toEqual(["src/score.js", "package.json"]);
  });
});

describe("failureSummary", () => {
  it("muestra los renglones de fallo aunque el resumen esté al final", () => {
    const out = [
      "ok 1 - CA-2: gana el local",
      "not ok 2 - CA-1: un marcador recién creado es empate",
      "  error: 'Expected values to be strictly equal'",
      "ok 3 - CA-3",
      "# pass 6",
      "# fail 2",
    ].join("\n");
    const s = failureSummary(out);
    expect(s).toContain("not ok 2 - CA-1");
    expect(s).toContain("Expected values");
    expect(s).not.toContain("ok 3");
  });

  it("si no reconoce fallos, usa los últimos renglones", () => {
    expect(failureSummary("uno\ndos\ntres", 2)).toBe("dos\ntres");
  });
});

describe("stripAnsi", () => {
  it("quita colores y deja el texto", () => {
    expect(stripAnsi("\x1b[90mTests:\x1b[39m    \x1b[32;1m3 passed\x1b[39;22m")).toBe("Tests:    3 passed");
  });

  it("con los colores quitados se reconoce un fallo de php artisan test", () => {
    const out = "  \x1b[41;1m FAILED \x1b[49;22m \x1b[1mTests\\Feature\\HomeTest\x1b[22m > home\n  \x1b[90mTests:\x1b[39m 1 failed";
    expect(failureSummary(stripAnsi(out))).toContain("FAILED  Tests\\Feature\\HomeTest > home");
  });
});

describe("tail", () => {
  it("se queda con los últimos renglones", () => {
    expect(tail("a\nb\nc\nd\n", 2)).toBe("c\nd");
  });
});
