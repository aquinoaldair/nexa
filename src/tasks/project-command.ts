// Correr los comandos del proyecto (los de .nexa.yml: setup, build, lint, test, e2e) dentro de un worktree.
//
// Estos SÍ pasan por la terminal (shell): los escribiste tú (texto confiable) y pueden necesitar
// cosas como "composer install && npm ci". Los prompts de IA, nunca.

import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { run } from "../exec.js";
import { expandDocker, prepareDockerHost, type DockerRuntime } from "../project/docker-run.js";
import { failureSummary, stripAnsi } from "./checks.js";

export const COMMAND_TIMEOUT_MS = 15 * 60 * 1000;

export interface CommandResult {
  ok: boolean;
  detail: string;
}

// El repo principal (tu carpeta), visto desde cualquier worktree: --git-common-dir apunta a su .git.
export function mainRepoRoot(cwd: string): string {
  return dirname(run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd }));
}

// Corre un comando del proyecto en `cwd`. La salida completa queda en <logDir>/<name>.log.
// Variables para el comando: NEXA_REPO_ROOT (tu carpeta principal), útil para copiar un .env:
//   cp "$NEXA_REPO_ROOT/.env" .env
// y PWD, la carpeta donde corre (el worktree del task).
// docker: la sección `docker:` de .nexa.yml, para cambiar {docker} por el docker run completo. Lo que
// se te muestra es el comando tal como lo escribiste; el log guarda el que de verdad corrió.
export function runProjectCommand(cwd: string, name: string, cmd: string, logDir: string, docker?: DockerRuntime): CommandResult {
  const started = Date.now();
  let real: string;
  try {
    real = expandDocker(cmd, docker);
  } catch (e) {
    return { ok: false, detail: `${cmd} · ${(e as Error).message}` };
  }
  prepareDockerHost(cmd);
  const r = spawnSync(real, {
    cwd,
    shell: true,
    encoding: "utf8",
    timeout: COMMAND_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    // PWD explícito: comandos como `docker run -v "$PWD":/app` deben montar ESTA carpeta (el worktree),
    // no la carpeta desde donde se lanzó nexa.
    // NEXA_DOCKER_NETWORK: la red de Docker de los comandos (con services:, la de la copia del task),
    // para scripts que lanzan sus propios contenedores, como unas pruebas de navegador.
    env: {
      ...process.env,
      PWD: cwd,
      NEXA_REPO_ROOT: mainRepoRoot(cwd),
      ...(docker?.network ? { NEXA_DOCKER_NETWORK: docker.network } : {}),
    },
  });
  // Ctrl+C mientras corría: se corta todo, no se sigue con el siguiente comando.
  if (r.signal === "SIGINT" || r.status === 130) process.exit(130);
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  const output = stripAnsi(`${r.stdout ?? ""}${r.stderr ?? ""}`);

  mkdirSync(logDir, { recursive: true });
  const logFile = join(logDir, `${name}.log`);
  writeFileSync(logFile, `$ ${real}\n\n${output}`);
  const logRel = relative(cwd, logFile);

  if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
    return { ok: false, detail: `${cmd} · no terminó en ${COMMAND_TIMEOUT_MS / 60000} min (log: ${logRel})` };
  }
  if (r.status === 0) return { ok: true, detail: `${cmd} · ${secs}s` };
  return {
    ok: false,
    detail: `${cmd} · falló (código ${r.status}) en ${secs}s\n${indent(failureSummary(output))}\n      Log completo: ${logRel}`,
  };
}

export function indent(text: string): string {
  return text
    .split("\n")
    .map((l) => `        ${l}`)
    .join("\n");
}
