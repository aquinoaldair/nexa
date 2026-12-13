import { describe, expect, it } from "vitest";
import {
  bumpFor,
  changelogSection,
  changesSince,
  isNewer,
  isReleaseCommit,
  latestVersion,
  nextVersion,
  parseCommit,
  prependChangelog,
} from "./version.js";

const c = (subject: string, body = "", hash = "abcdef1234567") => parseCommit(hash, subject, body);

describe("parseCommit", () => {
  it("lee tipo, tema y descripción", () => {
    expect(c("feat(task-run): ciclo completo")).toMatchObject({
      type: "feat",
      scope: "task-run",
      breaking: false,
      description: "ciclo completo",
    });
  });
  it("sin tema", () => {
    expect(c("fix: algo")).toMatchObject({ type: "fix", scope: null });
  });
  it("detecta el ! como cambio que rompe", () => {
    expect(c("feat(config)!: nuevo formato").breaking).toBe(true);
  });
  it("detecta BREAKING CHANGE en el cuerpo", () => {
    expect(c("refactor: x", "Detalle.\n\nBREAKING CHANGE: se quita --foo").breaking).toBe(true);
  });
  it("un mensaje no convencional queda con tipo null", () => {
    expect(c("arreglos varios")).toMatchObject({ type: null, description: "arreglos varios" });
  });
  it("reconoce el commit de versión", () => {
    expect(isReleaseCommit(c("chore(release): v0.2.0"))).toBe(true);
    expect(isReleaseCommit(c("chore: v0.2.0"))).toBe(false);
  });
});

describe("bumpFor", () => {
  it("un cambio que rompe gana", () => {
    expect(bumpFor([c("fix: a"), c("feat!: b"), c("feat: c")])).toBe("major");
  });
  it("feat sube la menor", () => {
    expect(bumpFor([c("fix: a"), c("feat: b")])).toBe("minor");
  });
  it("fix y perf suben el parche", () => {
    expect(bumpFor([c("fix: a"), c("docs: b")])).toBe("patch");
    expect(bumpFor([c("perf: a")])).toBe("patch");
  });
  it("solo docs/test/chore: no hace falta versión", () => {
    expect(bumpFor([c("docs: a"), c("test: b"), c("chore: c")])).toBeNull();
    expect(bumpFor([])).toBeNull();
  });
});

describe("nextVersion", () => {
  it("sube cada número y reinicia los de la derecha", () => {
    expect(nextVersion("0.1.3", "patch")).toBe("0.1.4");
    expect(nextVersion("0.1.3", "minor")).toBe("0.2.0");
    expect(nextVersion("0.1.3", "major")).toBe("1.0.0");
  });
  it("rechaza algo que no es MAYOR.MENOR.PARCHE", () => {
    expect(() => nextVersion("1.0", "patch")).toThrow();
  });
});

describe("isNewer", () => {
  it("compara número por número, no como texto", () => {
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("0.9.0", "0.10.0")).toBe(false);
    expect(isNewer("1.0.0", "1.0.0")).toBe(false);
  });
});

describe("changelogSection: la explicación de cada cambio", () => {
  it("pone el cuerpo del commit debajo de la viñeta, sin las firmas", () => {
    const text = changelogSection("0.8.0", "2026-12-13", [
      c("feat(pr): aviso de dependencias", "Al unir un PR no se instalaban\nlas librerías.\n\nAhora el PR lo avisa.\n\nCo-Authored-By: Claude <x@y.z>"),
      c("fix(spec): sin cuerpo"),
    ]);
    expect(text).toContain("- **pr:** aviso de dependencias (abcdef1)\n\n  Al unir un PR no se instalaban\n  las librerías.\n\n  Ahora el PR lo avisa.\n");
    expect(text).not.toContain("Co-Authored-By");
    expect(text).toContain("- **spec:** sin cuerpo (abcdef1)\n");
  });
});

describe("changelogSection", () => {
  it("agrupa por sección y omite docs/test/chore", () => {
    const text = changelogSection("0.2.0", "2026-12-11", [
      c("feat(update): nexa update", "", "1111111aaaa"),
      c("fix: mensaje", "", "2222222bbbb"),
      c("docs: README", "", "3333333cccc"),
      c("refactor(spec)!: otro formato", "", "4444444dddd"),
    ]);
    expect(text).toBe(
      [
        "## v0.2.0 — 2026-12-11",
        "",
        "### Cambios que rompen",
        "",
        "- **spec:** otro formato (4444444)",
        "",
        "### Nuevo",
        "",
        "- **update:** nexa update (1111111)",
        "",
        "### Arreglos",
        "",
        "- mensaje (2222222)",
        "",
      ].join("\n"),
    );
  });
  it("lo avisa si no hay nada visible", () => {
    expect(changelogSection("0.1.1", "2026-12-11", [c("docs: x")])).toContain("Sin cambios visibles");
  });
});

describe("prependChangelog", () => {
  it("crea el archivo con título", () => {
    const out = prependChangelog(null, "## v0.1.0 — hoy\n");
    expect(out.startsWith("# Cambios en nexa")).toBe(true);
    expect(out).toContain("## v0.1.0 — hoy");
  });
  it("pone la versión nueva arriba de las anteriores", () => {
    const old = prependChangelog(null, "## v0.1.0 — ayer\n");
    const out = prependChangelog(old, "## v0.2.0 — hoy\n");
    expect(out.indexOf("v0.2.0")).toBeLessThan(out.indexOf("v0.1.0"));
    expect(out.startsWith("# Cambios en nexa")).toBe(true);
  });
});

describe("latestVersion", () => {
  it("elige la más nueva comparando números", () => {
    expect(latestVersion(["v0.9.0", "v0.10.0", "v0.2.1"])).toBe("0.10.0");
  });
  it("ignora etiquetas que no son versiones", () => {
    expect(latestVersion(["inicio", "v1.0", "0.5.0", "v0.3.0"])).toBe("0.3.0");
    expect(latestVersion([])).toBeNull();
  });
});

describe("changesSince", () => {
  const log = prependChangelog(
    prependChangelog(prependChangelog(null, "## v0.1.0 — a\n\n- uno\n"), "## v0.2.0 — b\n\n- dos\n"),
    "## v0.3.0 — c\n\n- tres\n",
  );
  it("muestra solo las versiones más nuevas que la tuya", () => {
    const out = changesSince(log, "0.1.0");
    expect(out).toContain("v0.3.0");
    expect(out).toContain("v0.2.0");
    expect(out).not.toContain("v0.1.0");
    expect(out).not.toContain("# Cambios en nexa");
  });
  it("nada si ya tienes la última", () => {
    expect(changesSince(log, "0.3.0")).toBe("");
  });
});
