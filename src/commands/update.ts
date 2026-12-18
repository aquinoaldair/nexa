// `nexa update`: cambia esta instalación de nexa a la última versión publicada (la etiqueta vX.Y.Z
// más nueva en GitHub). `nexa update --check` solo dice si hay una nueva, sin cambiar nada.
//
// Una instalación que se actualiza sola es un clon de git parado en una versión (no en una rama).
// Si nexa corre desde una copia de desarrollo (en una rama o con cambios sin commit), no la toca:
// ahí la actualizas tú con git.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { changesSince, isNewer, latestVersion } from "../release/version.js";

// La carpeta donde está instalado este nexa: este archivo vive en dist/commands/update.js.
const installRoot = fileURLToPath(new URL("../../", import.meta.url));

function ok(msg: string) {
  console.log(`  ✓ ${msg}`);
}

export function runUpdate(opts: { check?: boolean }): void {
  const git = (...args: string[]) => run("git", args, { cwd: installRoot });
  const current = (JSON.parse(readFileSync(join(installRoot, "package.json"), "utf8")) as { version: string }).version;

  if (tryRun("git", ["rev-parse", "--is-inside-work-tree"], { cwd: installRoot }) !== "true") {
    throw new NexaError(`nexa no está instalado desde un clon de git (${installRoot}). Reinstálalo como dice el README.`);
  }

  // --- ¿Es la copia de desarrollo? ---
  // Se revisa antes que la versión: después de un release, la copia de desarrollo ya trae la versión
  // nueva en su package.json y diría «tienes la más nueva» aunque la instalación publicada siga atrás.
  const branch = git("branch", "--show-current");
  if (branch) {
    throw new NexaError(
      `Este nexa corre desde una copia de desarrollo (${installRoot}, rama ${branch}).\n` +
        `  nexa update no cambia esa carpeta ni revisa la instalación publicada.\n` +
        `  Para actualizar la publicada, corre nexa update con el nexa instalado (no con la copia de desarrollo).`,
    );
  }

  // --- ¿Hay una versión nueva? ---
  // --force: si una etiqueta se movió en GitHub, gana la de GitHub.
  git("fetch", "--quiet", "--tags", "--force", "origin");
  const latest = latestVersion(git("tag", "--list", "v*").split("\n"));
  if (!latest || !isNewer(latest, current)) {
    console.log(`✓ Tienes la versión más nueva: v${current}`);
    return;
  }

  const changelog = tryRun("git", ["show", `v${latest}:CHANGELOG.md`], { cwd: installRoot }) ?? "";
  const changes = changesSince(changelog, current);
  console.log(`Hay una versión nueva: v${current} → v${latest}\n`);
  if (changes) console.log(`${changes.replace(/^/gm, "  ")}\n`);

  if (opts.check) {
    console.log("Para actualizar: nexa update");
    return;
  }

  // --- ¿Es una instalación que se puede actualizar sola? ---
  const dirty = git("status", "--porcelain");
  if (dirty) {
    throw new NexaError(`La instalación de nexa tiene cambios sin commit, no la toco:\n${dirty}`);
  }

  // --- Actualizar; si algo falla, regresar a la versión de antes ---
  const install = (version: string) => {
    git("checkout", "--quiet", `v${version}`);
    run("npm", ["ci", "--no-audit", "--no-fund"], { cwd: installRoot });
    run("npm", ["run", "build"], { cwd: installRoot });
  };

  console.log(`Actualizando a v${latest} (descarga dependencias, puede tardar un poco)…`);
  try {
    install(latest);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    try {
      install(current);
    } catch {
      throw new NexaError(
        `Falló la actualización y no pude regresar a v${current}:\n  ${why}\n` +
          `  Arréglalo a mano en ${installRoot}: git checkout v${current} && npm ci && npm run build`,
      );
    }
    throw new NexaError(`Falló la actualización; sigues en v${current}:\n  ${why}`);
  }
  ok(`nexa actualizado: v${current} → v${latest}`);

  // Las skills instaladas (nexa skills install) se cambian por las de la versión nueva. Lo hace el nexa
  // nuevo, que es el que sabe cuáles trae.
  const skills = tryRun(process.execPath, [join(installRoot, "dist", "cli.js"), "skills", "install", "--refresh"]);
  if (skills) console.log(skills.replace(/^/gm, "  "));
}
