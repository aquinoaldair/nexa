import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ensureWorktree, findWorktree } from "./find-worktree.js";
import { commitFiles } from "./remote-commit.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

// Un remoto y dos clones: el de quien abre el task (producto) y el de quien lo programa.
function setup() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "nexa-wt-")));
  const origin = join(dir, "origin.git");
  git(dir, "init", "--quiet", "--bare", "-b", "main", origin);
  const pm = join(dir, "pm", "app");
  mkdirSync(pm, { recursive: true });
  git(pm, "init", "--quiet", "-b", "main");
  git(pm, "remote", "add", "origin", origin);
  writeFileSync(join(pm, "README.md"), "hola\n");
  git(pm, "add", "-A");
  git(pm, "commit", "--quiet", "-m", "chore: inicio");
  git(pm, "push", "--quiet", "-u", "origin", "main");
  const dev = join(dir, "dev", "app");
  mkdirSync(join(dir, "dev"));
  git(join(dir, "dev"), "clone", "--quiet", origin, "app");
  return { dir, pm, dev };
}

// commit-tree toma tu nombre y correo de git: en la prueba, uno de mentira.
function asTester<T>(fn: () => T): T {
  for (const v of ["GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"]) vi.stubEnv(v, "t");
  for (const v of ["GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"]) vi.stubEnv(v, "t@t");
  try {
    return fn();
  } finally {
    vi.unstubAllEnvs();
  }
}

describe("commitFiles", () => {
  it("crea el commit con los archivos sin tocar tu carpeta ni tu índice", () => {
    const { dir, pm } = setup();
    const spec = join(dir, "spec.md");
    writeFileSync(spec, "# Spec\n");
    writeFileSync(join(pm, "README.md"), "cambio sin commit\n");
    const sha = git(pm, "rev-parse", "HEAD");

    const commit = asTester(() =>
      commitFiles(pm, "origin/main", [{ path: "specs/1-x/spec.md", source: spec }], ["docs(spec): spec del task #1", "Título"]),
    );

    expect(git(pm, "show", `${commit}:specs/1-x/spec.md`)).toBe("# Spec");
    expect(git(pm, "show", `${commit}:README.md`)).toBe("hola");
    expect(git(pm, "log", "-1", "--format=%s%n%b", commit)).toBe("docs(spec): spec del task #1\nTítulo");
    expect(git(pm, "rev-parse", `${commit}^`)).toBe(sha);
    // Tu carpeta sigue igual: el cambio sin commit está, y nada quedó en el índice.
    expect(readFileSync(join(pm, "README.md"), "utf8")).toBe("cambio sin commit\n");
    expect(git(pm, "status", "--porcelain")).toBe("M README.md");
    expect(git(pm, "rev-parse", "HEAD")).toBe(sha);
  });
});

describe("ensureWorktree", () => {
  it("crea el worktree desde la rama del remoto cuando el task no tiene", () => {
    const { dir, pm, dev } = setup();
    const spec = join(dir, "spec.md");
    writeFileSync(spec, "# Spec\n");
    const commit = asTester(() => commitFiles(pm, "origin/main", [{ path: "specs/3-filtro/spec.md", source: spec }], ["docs(spec): spec del task #3"]));
    git(pm, "push", "--quiet", "origin", `${commit}:refs/heads/task/3-filtro`);

    expect(() => findWorktree(3, dev)).toThrow("nexa task run 3 lo crea");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const wt = ensureWorktree(3, dev);
    log.mockRestore();

    expect(wt).toBe(join(dir, "dev", "app-tasks", "3-filtro"));
    expect(readFileSync(join(wt, "specs/3-filtro/spec.md"), "utf8")).toBe("# Spec\n");
    expect(git(wt, "rev-parse", "--abbrev-ref", "HEAD")).toBe("task/3-filtro");
    expect(git(wt, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe("origin/task/3-filtro");
    // La segunda vez lo encuentra, también desde dentro del worktree.
    expect(ensureWorktree(3, wt)).toBe(wt);
    expect(findWorktree(3, dev)).toBe(wt);
  });

  it("sin worktree ni rama, lo dice", () => {
    const { dev } = setup();
    expect(() => ensureWorktree(9, dev)).toThrow("No encuentro el task #9");
  });
});
