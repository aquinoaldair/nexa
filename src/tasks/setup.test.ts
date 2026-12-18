import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fingerprint, runSetup, setupReason } from "./setup.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf8" });

// Un repo de prueba con un package.json versionado y node_modules/ y .nexa/ ignorados.
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "nexa-setup-"));
  git(dir, "init", "--quiet", "-b", "main");
  writeFileSync(join(dir, ".gitignore"), ".nexa/\nnode_modules/\n.env\n");
  writeFileSync(join(dir, "package.json"), '{"name":"x"}\n');
  git(dir, "add", ".");
  git(dir, "commit", "--quiet", "-m", "chore: inicio");
  return dir;
}

const INSTALL = "mkdir -p node_modules && echo ok > node_modules/x";

describe("fingerprint", () => {
  it("no depende del orden y cambia con el contenido", () => {
    const a = fingerprint({ "package.json": "1", "composer.lock": "2" });
    expect(fingerprint({ "composer.lock": "2", "package.json": "1" })).toBe(a);
    expect(fingerprint({ "package.json": "1", "composer.lock": "3" })).not.toBe(a);
  });
  it("ignora los archivos que no existen", () => {
    expect(fingerprint({ "package.json": "1", "yarn.lock": null })).toBe(fingerprint({ "package.json": "1" }));
  });
});

describe("setupReason y runSetup", () => {
  it("pide setup si nunca corrió, y ya no después de correrlo", () => {
    const dir = repo();
    expect(setupReason(dir, INSTALL)).toBe("nunca corrió en este worktree");
    expect(runSetup(dir, INSTALL).ok).toBe(true);
    expect(existsSync(join(dir, "node_modules", "x"))).toBe(true);
    expect(setupReason(dir, INSTALL)).toBeNull();
  });

  it("lo vuelve a pedir si cambian las dependencias o el comando", () => {
    const dir = repo();
    runSetup(dir, INSTALL);
    expect(setupReason(dir, `${INSTALL} && true`)).toBe("cambió el comando en .nexa.yml");
    writeFileSync(join(dir, "package.json"), '{"name":"x","dependencies":{"y":"1"}}\n');
    expect(setupReason(dir, INSTALL)).toBe("cambiaron las dependencias");
  });

  it("si falla, no guarda la huella y lo sigue pidiendo", () => {
    const dir = repo();
    const r = runSetup(dir, "echo 'no hay red' >&2; exit 3");
    expect(r.ok).toBe(false);
    expect(r.detail).toContain("falló (código 3)");
    expect(setupReason(dir, "echo 'no hay red' >&2; exit 3")).toBe("nunca corrió en este worktree");
  });

  it("falla si deja archivos que git no ignora", () => {
    const dir = repo();
    const r = runSetup(dir, "echo x > generado.txt");
    expect(r.ok).toBe(false);
    expect(r.detail).toContain("generado.txt");
    expect(r.detail).toContain(".gitignore");
  });

  it("dentro de un worktree, $NEXA_REPO_ROOT apunta a tu carpeta principal", () => {
    const main = repo();
    writeFileSync(join(main, ".env"), "APP_KEY=secreto\n");
    const worktree = join(mkdtempSync(join(tmpdir(), "nexa-worktree-")), "1-x");
    git(main, "worktree", "add", "--quiet", "-b", "task/1-x", worktree);
    expect(existsSync(join(worktree, ".env"))).toBe(false); // el worktree nace sin .env
    expect(runSetup(worktree, 'cp "$NEXA_REPO_ROOT/.env" .env').ok).toBe(true);
    expect(readFileSync(join(worktree, ".env"), "utf8")).toBe("APP_KEY=secreto\n");
  });
});
