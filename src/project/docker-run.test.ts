import { describe, expect, it } from "vitest";
import { coderDockerRule, dockerPrefix, expandDocker } from "./docker-run.js";

const tienda = { image: "tienda-app:php8.3.14", workdir: "/var/www" };

describe("{docker}", () => {
  it("el docker run: tu usuario, el worktree montado, sin entrypoint, HOME y la caché de composer", () => {
    expect(dockerPrefix(tienda)).toBe(
      'docker run --rm --entrypoint= -u "$(id -u):$(id -g)" -e HOME=/tmp -e COMPOSER_CACHE_DIR=/tmp/composer-cache ' +
        '-v "$HOME/.cache/composer":/tmp/composer-cache -v "$PWD":/var/www -w /var/www tienda-app:php8.3.14',
    );
  });

  it("con red, y con el entrypoint de la imagen si se pide", () => {
    const p = dockerPrefix({ ...tienda, network: "tienda_default", entrypoint: true });
    expect(p).toContain("--network tienda_default tienda-app:php8.3.14");
    expect(p).not.toContain("--entrypoint");
  });

  it("cambia cada {docker} del comando", () => {
    const cmd = expandDocker("{docker} composer install && npm ci && {docker} php artisan key:generate", tienda);
    expect(cmd.match(/docker run --rm/g)).toHaveLength(2);
    expect(cmd).toContain("tienda-app:php8.3.14 composer install && npm ci && docker run");
    expect(expandDocker("npm test", undefined)).toBe("npm test");
  });

  it("{docker} sin la sección docker: es un error que dice qué hacer", () => {
    expect(() => expandDocker("{docker} php artisan test", undefined)).toThrow(/sección `docker:`/);
  });

  it("al coder le da el prefijo para cualquier otro comando de PHP; sin Docker, nada", () => {
    expect(coderDockerRule(tienda)).toContain("`composer require`");
    expect(coderDockerRule(tienda)).toContain(dockerPrefix(tienda));
    expect(coderDockerRule(undefined)).toBe("");
  });

  it("con copia de la base, el coder sabe que sus pruebas usan la suya y no la de desarrollo", () => {
    const rule = coderDockerRule({ ...tienda, services: ["db"], network: "tienda-v2-nexa-3_nexa" });
    expect(rule).toContain("su propia copia de `db`");
    expect(rule).toContain("--network tienda-v2-nexa-3_nexa");
    expect(coderDockerRule(tienda)).not.toContain("copia");
  });
});
