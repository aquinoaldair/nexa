// `{docker}` en los comandos de .nexa.yml: correr un comando dentro de un contenedor desechable con la
// imagen del proyecto (la misma de producción), en vez de con lo que tengas instalado en tu máquina.
//
// Así, "en mi máquina sí funciona" deja de ser un tema: las pruebas, composer y artisan corren con
// la misma versión de PHP y las mismas extensiones que la imagen. Por ejemplo, `composer require`
// resuelve versiones para el PHP de la imagen, no para el de tu máquina.
//
// Lo difícil lo pone nexa, para que .nexa.yml quede legible:
//   - el worktree del task montado en la carpeta de trabajo de la imagen ("$PWD", no tu carpeta principal);
//   - tu usuario (-u): lo que se genere queda a tu nombre y `task clean` lo puede borrar;
//   - sin el entrypoint de la imagen: suele preparar el servidor (permisos de storage para php-fpm) y,
//     corriendo con tu usuario, puede fallar. `entrypoint: true` lo deja si la imagen lo necesita;
//   - HOME en /tmp (tu usuario no tiene casa dentro de la imagen) y la caché de composer de tu
//     máquina, para no descargar todo en cada worktree.

import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { NexaError } from "../errors.js";

export const DOCKER_MARK = "{docker}";

export interface DockerRuntime {
  image: string;
  workdir: string;
  network?: string; // la red donde corren los comandos (con services:, la de la copia del task)
  entrypoint?: boolean; // true: usar el entrypoint de la imagen
  // Los servicios de Docker Compose con los que hablan las pruebas (la base): cada task usa su
  // propia copia, vacía, en su propia red (ver project/task-services.ts).
  services?: string[];
  databases?: string[]; // las bases que nexa crea en cada copia (las que piden las pruebas)
}

// La caché de composer de tu máquina, compartida con el contenedor.
export const composerCacheDir = () => join(homedir(), ".cache", "composer");

// El `docker run …` completo que reemplaza a {docker}. Corre con sh (por $(id -u) y "$PWD").
export function dockerPrefix(d: DockerRuntime): string {
  return [
    "docker run --rm",
    ...(d.entrypoint ? [] : ["--entrypoint="]),
    `-u "$(id -u):$(id -g)"`,
    "-e HOME=/tmp",
    "-e COMPOSER_CACHE_DIR=/tmp/composer-cache",
    `-v "$HOME/.cache/composer":/tmp/composer-cache`,
    `-v "$PWD":${d.workdir}`,
    `-w ${d.workdir}`,
    ...(d.network ? [`--network ${d.network}`] : []),
    d.image,
  ].join(" ");
}

export const usesDockerMark = (cmd: string) => cmd.includes(DOCKER_MARK);

// Cambia {docker} por el docker run. Sin la sección `docker:` en .nexa.yml, {docker} es un error claro.
export function expandDocker(cmd: string, d: DockerRuntime | undefined): string {
  if (!usesDockerMark(cmd)) return cmd;
  if (!d) {
    throw new NexaError(
      `El comando usa ${DOCKER_MARK}, pero .nexa.yml no tiene la sección \`docker:\` (image y workdir). ` +
        "Agrégala, o vuelve a correr `nexa init --force` para que la proponga.",
    );
  }
  return cmd.split(DOCKER_MARK).join(dockerPrefix(d));
}

// Antes de correr un comando con {docker}: que exista la caché de composer. Si no existe, Docker la
// crearía a nombre de root y ni tu usuario ni el contenedor podrían escribir en ella.
export function prepareDockerHost(cmd: string): void {
  if (usesDockerMark(cmd)) mkdirSync(composerCacheDir(), { recursive: true });
}

// Para el coder: los comandos de PHP corren en la imagen, y así corre cualquier otro (composer require,
// php artisan make:…). Sin Docker, nada.
export function coderDockerRule(d: DockerRuntime | undefined): string {
  if (!d) return "";
  return (
    `   Los comandos de PHP de este proyecto corren dentro de Docker, con la imagen \`${d.image}\` (el mismo PHP y las ` +
    "mismas extensiones que producción). Para cualquier otro comando de PHP o composer (`composer require`, " +
    "`php artisan make:…`), antepón:\n" +
    `   \`${dockerPrefix(d)}\`\n` +
    "   No uses el `php` ni el `composer` de la máquina: pueden ser de otra versión, y un composer.lock resuelto con " +
    "ellos puede no instalar en producción.\n" +
    (d.services?.length && d.network
      ? `   Las pruebas de este task usan su propia copia de ${d.services.map((s) => `\`${s}\``).join(", ")}, vacía al ` +
        `empezar y solo para este task, en la red \`${d.network}\` (ya va en el prefijo). No es la base de desarrollo.\n`
      : "")
  );
}
