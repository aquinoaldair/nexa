import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectCommands } from "./init.js";

// Un proyecto de prueba con los archivos dados (y un repo git, para saber qué se ignora).
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "nexa-init-"));
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });

describe("detectCommands", () => {
  it("React con npm", () => {
    const c = detectCommands(project({ "package.json": pkg({ build: "vite build", lint: "eslint .", test: "vitest" }), "package-lock.json": "{}" }));
    expect(c).toMatchObject({ setup: "npm ci", build: "npm run build", lint: "npm run lint", test: "npm test" });
  });

  it("Vue con pnpm", () => {
    const c = detectCommands(project({ "package.json": pkg({ test: "vitest" }), "pnpm-lock.yaml": "" }));
    expect(c).toMatchObject({ setup: "pnpm install --frozen-lockfile", test: "pnpm run test" });
  });

  it("Laravel: combina composer y npm, usa artisan y copia el .env ignorado", () => {
    const c = detectCommands(
      project({
        "composer.json": "{}",
        artisan: "",
        "package.json": pkg({ build: "vite build" }),
        "package-lock.json": "{}",
        ".env": "APP_KEY=x",
        ".gitignore": ".env\n",
      }),
    );
    expect(c.setup).toBe('composer install && npm ci && cp "$NEXA_REPO_ROOT/.env" .env');
    expect(c).toMatchObject({ build: "npm run build", test: "php artisan test", copiesEnv: true });
  });

  it("no copia un .env que git sí versiona", () => {
    const c = detectCommands(project({ "composer.json": "{}", ".env": "X=1" }));
    expect(c).toMatchObject({ setup: "composer install", copiesEnv: false });
  });

  it("Flutter", () => {
    const c = detectCommands(project({ "pubspec.yaml": "name: app" }));
    expect(c).toMatchObject({ setup: "flutter pub get", lint: "flutter analyze", test: "flutter test" });
  });

  it("proyecto no reconocido", () => {
    const c = detectCommands(project({ "README.md": "hola" }));
    expect(c.setup).toBeUndefined();
    expect(c.source).toContain("no reconocido");
  });
});
