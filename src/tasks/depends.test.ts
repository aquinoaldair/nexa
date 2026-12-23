import { describe, expect, it } from "vitest";
import type { Forge, ForgePr } from "../forge/types.js";
import { copyDependencies, dependencyProblem, dependencyWarning, divisionOf, openBlocker, parseDependencies, setSection } from "./depends.js";

const doc = (deps: string) => `# T\n\n## Problema\nx\n\n## Depende de\n${deps}\n\n## Fuera de alcance\n- y\n`;
const texts = (deps: string) => parseDependencies(doc(deps)).deps.map((d) => d.text);

describe("parseDependencies", () => {
  it("entiende tasks, PRs, MRs, partes y borradores", () => {
    expect(texts("- Task #12 — Registrar pagos\n- MR !45\n- PR #7\n- el merge request 8\n- Parte 1\n- Borrador registrar-pagos — Registrar\n- #9")).toEqual([
      "Task #12 — Registrar pagos", "MR !45", "PR #7", "MR !8", "Parte 1", "Borrador registrar-pagos — Registrar", "Task #9",
    ]);
  });

  it("varias en un renglón, sin repetir; un número en la descripción no cuenta", () => {
    expect(texts("- Task #12 y #13\n- Task #12 — arregla el #99")).toEqual(["Task #12", "Task #13"]);
  });

  it("sin sección, vacía o 'Ninguna' es no depender de nada", () => {
    for (const d of ["", "Ninguna", "- ninguno", "- **Ninguna**", "- No depende de nada", "- N/A"]) expect(parseDependencies(doc(d))).toEqual({ deps: [], problems: [] });
    expect(parseDependencies("# T\n")).toEqual({ deps: [], problems: [] });
  });

  it("lo que no se entiende es un problema, no una dependencia perdida", () => {
    expect(parseDependencies(doc("- el MR de Ana")).problems).toEqual(["el MR de Ana"]);
    expect(parseDependencies(doc("- Partes 1 y 2")).problems).toEqual(["Partes 1 y 2"]);
    // Empieza con "No", pero sí depende de algo.
    expect(texts("- No ejecutar hasta que se una el MR !45")).toEqual(["MR !45"]);
  });
});

describe("la spec", () => {
  it("copia lo acordado, reemplaza lo que inventó la IA y se puede repetir", () => {
    const interview = `${doc("- Task #12 — A")}\n## División\nParte 2 de 3 de «pagos»\n`;
    const once = copyDependencies(interview, doc("- Task #99"));
    expect(once).not.toContain("#99");
    expect(once.indexOf("## División")).toBeLessThan(once.indexOf("## Problema"));
    expect(divisionOf(once)).toBe("Parte 2 de 3 de «pagos»");
    expect(copyDependencies(interview, once)).toBe(once);
    expect(copyDependencies("# T\n\n## Problema\nx\n", doc("- Task #99"))).not.toContain("Depende de");
  });

  it("setSection no confunde un ejemplo dentro de un bloque de código", () => {
    const text = "# T\n\n## Problema\n```\n## Depende de\n- Task #1\n```\n";
    expect(setSection(text, "Depende de", "")).toBe(text);
  });

  it("el aviso y lo que impide abrirla", () => {
    expect(dependencyWarning(doc("- MR !45"))).toBe("⛔ No ejecutar hasta que esto esté unido a la rama principal: MR !45");
    expect(dependencyWarning(doc("Ninguna"))).toBeNull();
    expect(openBlocker(doc("- Task #1"))).toBeNull();
    expect(openBlocker(doc("- Borrador uno"))).toContain("nexa task open uno");
    expect(openBlocker(doc("- Parte 1"))).toContain("no es un task");
  });
});

describe("dependencyProblem", () => {
  const pr = (state: ForgePr["state"], base = "main"): ForgePr => ({ number: 45, state, base, branch: "task/12-a", headSha: "s", url: "U" });
  const forge = (prs: ForgePr[], closed: boolean | null = false) =>
    ({ kind: "gitlab", pr: "MR", taskPrs: () => prs, pullRequest: () => prs[0]!, issueClosed: () => closed }) as unknown as Forge;
  const task = parseDependencies(doc("- Task #12 — A")).deps[0]!;
  const check = (prs: ForgePr[], closed?: boolean) => dependencyProblem(forge(prs, closed), "main", task);

  it("solo cuenta unido a la rama base", () => {
    expect(check([pr("MERGED")])).toBeNull();
    expect(check([pr("CLOSED"), pr("MERGED")])).toBeNull();
    expect(check([pr("MERGED", "develop")])).toContain("se unió a develop, no a main");
  });

  it("dice qué hacer en cada caso", () => {
    expect(check([pr("OPEN")])).toContain("MR !45 sigue abierto. Únelo primero: U");
    expect(check([])).toContain("nexa task run 12");
    expect(check([pr("CLOSED")])).toContain("se cerró sin unir");
    expect(check([], true)).toContain("su issue está cerrado");
  });
});
