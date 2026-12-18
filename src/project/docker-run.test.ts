import { describe, expect, it } from "vitest";
import { coderDockerRule, dockerPrefix, expandDocker } from "./docker-run.js";

const ficein = { image: "ficein-app:php8.3.14", workdir: "/var/www" };

describe("{docker}", () => {
  it("el docker run: tu usuario, el worktree montado, sin entrypoint, HOME y la caché de composer", () => {
    expect(dockerPrefix(ficein)).toBe(
      'docker run --rm --entrypoint= -u "$(id -u):$(id -g)" -e HOME=/tmp -e COMPOSER_CACHE_DIR=/tmp/composer-cache ' +
        '-v "$HOME/.cache/composer":/tmp/composer-cache -v "$PWD":/var/www -w /var/www ficein-app:php8.3.14',
    );
  });

  it("con red, y con el entrypoint de la imagen si se pide", () => {
    const p = dockerPrefix({ ...ficein, network: "ficein_default", entrypoint: true });
    expect(p).toContain("--network ficein_default ficein-app:php8.3.14");
    expect(p).not.toContain("--entrypoint");
  });

  it("cambia cada {docker} del comando", () => {
    const cmd = expandDocker("{docker} composer install && npm ci && {docker} php artisan key:generate", ficein);
    expect(cmd.match(/docker run --rm/g)).toHaveLength(2);
    expect(cmd).toContain("ficein-app:php8.3.14 composer install && npm ci && docker run");
    expect(expandDocker("npm test", undefined)).toBe("npm test");
  });

  it("{docker} sin la sección docker: es un error que dice qué hacer", () => {
    expect(() => expandDocker("{docker} php artisan test", undefined)).toThrow(/sección `docker:`/);
  });

  it("al coder le da el prefijo para cualquier otro comando de PHP; sin Docker, nada", () => {
    expect(coderDockerRule(ficein)).toContain("`composer require`");
    expect(coderDockerRule(ficein)).toContain(dockerPrefix(ficein));
    expect(coderDockerRule(undefined)).toBe("");
  });

  it("con copia de la base, el coder sabe que sus pruebas usan la suya y no la de desarrollo", () => {
    const rule = coderDockerRule({ ...ficein, services: ["db"], network: "ficein-v2-nexa-3_nexa" });
    expect(rule).toContain("su propia copia de `db`");
    expect(rule).toContain("--network ficein-v2-nexa-3_nexa");
    expect(coderDockerRule(ficein)).not.toContain("copia");
  });
});
