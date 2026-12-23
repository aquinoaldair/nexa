import { describe, expect, it } from "vitest";
import { dependencyNotice, usesDocker } from "./deps-notice.js";

const only = (...files: string[]) => (f: string) => files.includes(f);

describe("dependencyNotice", () => {
  it("sin archivos de dependencias, no hay aviso", () => {
    expect(dependencyNotice(["routes/web.php", "app/X.php"], only("composer.lock"), false)).toBeNull();
  });

  it("Laravel con Vite: composer install y npm ci, sin el resto del setup", () => {
    const n = dependencyNotice(
      ["composer.json", "composer.lock", "package.json", "package-lock.json", "routes/web.php"],
      only("composer.lock", "package-lock.json"),
      false,
    )!;
    expect(n).toContain("(`composer.json`, `composer.lock`, `package.json`, `package-lock.json`)");
    expect(n).toContain("`composer install` y `npm ci`");
    expect(n).toContain("reinicia el servidor de desarrollo");
    expect(n).not.toContain(".env");
    expect(n).not.toContain("key:generate");
    expect(n).not.toContain("Docker");
  });

  it("con Docker, dice que se corra dentro del contenedor, con el comando que de verdad cambió", () => {
    const npm = dependencyNotice(["package.json", "package-lock.json"], only("package-lock.json"), true)!;
    expect(npm).toContain("córrelo dentro del contenedor (por ejemplo `docker compose exec <servicio> npm ci`)");
    expect(npm).not.toContain("composer");
    const both = dependencyNotice(["composer.lock", "package-lock.json"], only("composer.lock", "package-lock.json"), true)!;
    expect(both).toContain("córrelos dentro del contenedor (por ejemplo `docker compose exec <servicio> composer install`)");
  });

  it("solo PHP: no pide reiniciar el servidor de desarrollo", () => {
    expect(dependencyNotice(["composer.lock"], only("composer.lock"), false)).not.toContain("reinicia");
  });

  it("elige el gestor de JS según el lockfile que tiene el proyecto", () => {
    expect(dependencyNotice(["package.json"], only("pnpm-lock.yaml"), false)).toContain("`pnpm install`");
    expect(dependencyNotice(["package.json"], only("yarn.lock"), false)).toContain("`yarn install`");
    expect(dependencyNotice(["package.json"], only(), false)).toContain("`npm install`");
  });

  it("otros ecosistemas", () => {
    expect(dependencyNotice(["pubspec.yaml"], only(), false)).toContain("`flutter pub get`");
    expect(dependencyNotice(["requirements.txt"], only("requirements.txt"), false)).toContain("`pip install -r requirements.txt`");
    expect(dependencyNotice(["go.sum"], only(), false)).toContain("`go mod download`");
  });
});

describe("usesDocker", () => {
  it("detecta comandos que corren en Docker", () => {
    expect(usesDocker({ test: 'docker run --rm -v "$PWD":/app img php artisan test', build: "npm run build" })).toBe(true);
    expect(usesDocker({ test: "php artisan test", build: undefined })).toBe(false);
  });

  it("con la sección docker:, composer va con su docker run listo para copiar; npm sigue en tu máquina", () => {
    const docker = { image: "tienda-app:php8.3.14", workdir: "/var/www" };
    const n = dependencyNotice(["composer.lock", "package-lock.json"], only("composer.lock", "package-lock.json"), true, docker)!;
    expect(n).toContain("tienda-app:php8.3.14 composer install`");
    expect(n).toContain("`npm ci`");
    expect(n).not.toContain("docker compose exec");
  });
});
