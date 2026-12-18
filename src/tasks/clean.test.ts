import { describe, expect, it } from "vitest";
import { decideClean, parseWorktrees, pickPr, taskBranches, type TaskState } from "./clean.js";

const base: TaskState = {
  branch: "task/1-inertia",
  number: 1,
  slug: "inertia",
  worktree: "/x/BinniTaxi-tasks/1-inertia",
  dirty: false,
  localSha: "aaa",
  remote: true,
  pr: { number: 2, state: "MERGED", headSha: "aaa" },
};

describe("decideClean", () => {
  it("un task con su PR unido se limpia", () => {
    expect(decideClean(base, false)).toEqual({ clean: true, status: "PR #2 unido" });
  });

  it("nunca limpia un PR abierto, ni pidiéndolo", () => {
    const d = decideClean({ ...base, pr: { ...base.pr!, state: "OPEN" } }, true);
    expect(d.clean).toBe(false);
    expect(d.reason).toContain("sigue abierto");
  });

  it("nunca borra cambios sin commit", () => {
    expect(decideClean({ ...base, dirty: true }, true).reason).toContain("cambios sin commit");
  });

  it("nunca borra commits que no están en el PR", () => {
    expect(decideClean({ ...base, localSha: "bbb" }, true).reason).toContain("commits que no están en el PR");
  });

  it("cerrado sin unir o sin PR: solo si lo pides por número", () => {
    const closed = { ...base, pr: { ...base.pr!, state: "CLOSED" as const } };
    expect(decideClean(closed, false)).toEqual({ clean: false, status: "PR #2 cerrado sin unir", reason: "si ya no lo quieres: nexa task clean 1" });
    expect(decideClean(closed, true).clean).toBe(true);
    const noPr = { ...base, pr: null };
    expect(decideClean(noPr, false).clean).toBe(false);
    expect(decideClean(noPr, true)).toEqual({ clean: true, status: "sin PR" });
  });

  it("si la rama local ya no existe, decide por el PR", () => {
    expect(decideClean({ ...base, localSha: null, worktree: null }, false).clean).toBe(true);
  });
});

describe("parseWorktrees", () => {
  it("lee la carpeta principal y el worktree de cada rama", () => {
    const out = `worktree /x/BinniTaxi
HEAD 0623270
branch refs/heads/main

worktree /x/BinniTaxi-tasks/1-inertia
HEAD fa27996
branch refs/heads/task/1-inertia

worktree /x/suelto
HEAD 1234567
detached
`;
    const w = parseWorktrees(out);
    expect(w.main).toBe("/x/BinniTaxi");
    expect(w.byBranch.get("task/1-inertia")).toBe("/x/BinniTaxi-tasks/1-inertia");
    expect(w.byBranch.size).toBe(2);
  });
});

describe("pickPr", () => {
  it("prefiere el abierto, luego el unido, luego el más nuevo", () => {
    const c = (number: number, state: "OPEN" | "MERGED" | "CLOSED") => ({ number, state, headSha: "x" });
    expect(pickPr([c(2, "CLOSED"), c(5, "OPEN"), c(3, "MERGED")])?.number).toBe(5);
    expect(pickPr([c(2, "CLOSED"), c(3, "MERGED")])?.number).toBe(3);
    expect(pickPr([c(2, "CLOSED"), c(7, "CLOSED")])?.number).toBe(7);
    expect(pickPr([])).toBeNull();
  });
});

describe("taskBranches", () => {
  it("junta ramas locales y de GitHub sin repetir, y deja fuera las que no son de task", () => {
    expect(taskBranches(["task/10-b", "origin/task/1-inertia", "task/1-inertia", "main", "origin/HEAD"]).map((t) => t.branch)).toEqual([
      "task/1-inertia",
      "task/10-b",
    ]);
  });
});

describe("decideClean en GitLab", () => {
  it("dice MR en vez de PR", () => {
    const t = { branch: "task/1-a", number: 1, slug: "a", worktree: null, dirty: false, localSha: null, remote: true, pr: { number: 3, state: "OPEN" as const, headSha: "x" } };
    expect(decideClean(t, false, "MR")).toEqual({ clean: false, status: "MR #3 abierto", reason: "el MR sigue abierto: únelo o ciérralo primero" });
  });
});
