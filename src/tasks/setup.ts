// `commands.setup`: preparar la mesa de trabajo (instalar dependencias, copiar un .env...).
//
// La mesa es un git worktree: solo trae lo que está en git. node_modules/, vendor/, .env y
// compañía no llegan, así que sin setup las pruebas fallan por algo que no es culpa del coder.
//
// Cuándo corre:
//   - al final de `nexa task open`
//   - en `nexa task check`, solo si cambiaron los archivos de dependencias desde la última vez
//     (o si nunca corrió en esta mesa)
//   - a mano, con `nexa task setup`
//
// Para saber si "cambiaron las dependencias" se guarda una huella (hash) de esos archivos en
// .nexa/setup.json después de cada setup exitoso.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../exec.js";
import { NEXA_DIR } from "./drafts.js";
import { indent, runProjectCommand, type CommandResult } from "./project-command.js";

// Archivos que, si cambian, piden volver a instalar dependencias (solo en la raíz del repo).
export const DEPENDENCY_FILES = [
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "composer.json",
  "composer.lock",
  "pubspec.yaml",
  "pubspec.lock",
  "requirements.txt",
  "pyproject.toml",
  "poetry.lock",
  "Gemfile",
  "Gemfile.lock",
  "go.mod",
  "go.sum",
  "Cargo.toml",
  "Cargo.lock",
];

// La huella: un hash del nombre y contenido de cada archivo de dependencias que exista.
// Pieza pura: recibe los contenidos ya leídos.
export function fingerprint(files: Record<string, string | null>): string {
  const h = createHash("sha256");
  for (const name of Object.keys(files).sort()) {
    const content = files[name];
    if (content === null) continue;
    h.update(`${name}\0${content}\0`);
  }
  return h.digest("hex");
}

function currentFingerprint(root: string): string {
  const files: Record<string, string | null> = {};
  for (const f of DEPENDENCY_FILES) {
    const p = join(root, f);
    files[f] = existsSync(p) ? readFileSync(p, "utf8") : null;
  }
  return fingerprint(files);
}

interface Stamp {
  command: string;
  fingerprint: string;
  at: string;
}

const stampPath = (root: string) => join(root, NEXA_DIR, "setup.json");

function readStamp(root: string): Stamp | null {
  try {
    return JSON.parse(readFileSync(stampPath(root), "utf8")) as Stamp;
  } catch {
    return null;
  }
}

// ¿Hace falta correr setup? Si nunca corrió aquí, si cambió el comando o si cambiaron las dependencias.
export function setupReason(root: string, cmd: string): string | null {
  const stamp = readStamp(root);
  if (!stamp) return "nunca corrió en esta mesa";
  if (stamp.command !== cmd) return "cambió el comando en .nexa.yml";
  if (stamp.fingerprint !== currentFingerprint(root)) return "cambiaron las dependencias";
  return null;
}

// Corre setup y, si sale bien, guarda la huella. También revisa que setup no deje archivos que
// git no ignora: ensuciarían la mesa y "Mesa ordenada" fallaría en el siguiente task check.
export function runSetup(root: string, cmd: string): CommandResult {
  const r = runProjectCommand(root, "setup", cmd, join(root, NEXA_DIR, "setup"));
  if (!r.ok) return r;

  mkdirSync(join(root, NEXA_DIR), { recursive: true });
  const stamp: Stamp = { command: cmd, fingerprint: currentFingerprint(root), at: new Date().toISOString() };
  writeFileSync(stampPath(root), JSON.stringify(stamp, null, 2));

  const dirty = run("git", ["status", "--porcelain"], { cwd: root });
  if (dirty) {
    return {
      ok: false,
      detail:
        `${r.detail}, pero dejó cambios que git ve:\n${indent(dirty)}\n` +
        `      Si son archivos generados (dependencias, .env...), agrégalos a .gitignore.\n` +
        `      Si setup modificó un archivo versionado (p. ej. un lockfile), haz commit de ese cambio.`,
    };
  }
  return r;
}
