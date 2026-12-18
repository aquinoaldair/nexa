import { describe, expect, it } from "vitest";
import { issueBody, issueNumberFromUrl, taskNames, worksRoot } from "./names.js";

describe("taskNames", () => {
  it("arma rama, worktree y carpeta de la spec a partir del número y el nombre", () => {
    const n = taskNames("/home/a/personal/marcador-demo", 1, "mostrar-quien-va-ganando");
    expect(n.branch).toBe("task/1-mostrar-quien-va-ganando");
    expect(n.worktree).toBe("/home/a/personal/marcador-demo-tasks/1-mostrar-quien-va-ganando");
    expect(n.specsDir).toBe("specs/1-mostrar-quien-va-ganando");
  });

  it("los worktrees viven al lado del repo, no dentro", () => {
    expect(worksRoot("/x/proyecto")).toBe("/x/proyecto-tasks");
  });
});

describe("issueNumberFromUrl", () => {
  it("saca el número de la URL que devuelve gh", () => {
    expect(issueNumberFromUrl("https://github.com/aquinoaldair/marcador-demo/issues/12\n")).toBe(12);
  });

  it("falla con algo que no es una URL de issue", () => {
    expect(() => issueNumberFromUrl("https://github.com/a/b/pull/3")).toThrow(/número del issue/);
  });
});

describe("issueBody", () => {
  it("incluye la spec y el link a donde quedó archivada", () => {
    const body = issueBody("# Título\n\n## Problema\nx\n", "https://github.com/a/b/blob/task/1-x/specs/1-x/spec.md");
    expect(body).toContain("## Problema");
    expect(body).toContain("[task/1-x/specs/1-x/spec.md](https://github.com/a/b/blob/task/1-x/specs/1-x/spec.md)");
  });
});
