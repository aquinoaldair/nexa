import { describe, expect, it } from "vitest";
import { isConventional, parseMergeTreeConflicts, parseTaskBranch, tail } from "./checks.js";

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

describe("tail", () => {
  it("se queda con los últimos renglones", () => {
    expect(tail("a\nb\nc\nd\n", 2)).toBe("c\nd");
  });
});
