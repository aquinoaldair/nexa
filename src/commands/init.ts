// `nexa init`: crea .nexa.yml en el repo actual (detectando comandos) y, si falta,
// la config global con los agentes por defecto.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigError } from "../errors.js";
import { findRepoRoot, globalConfigPath, PROJECT_CONFIG_FILE } from "../config/paths.js";
import { ensureGitignored } from "../tasks/drafts.js";

interface DetectedCommands {
  build?: string;
  lint?: string;
  test?: string;
  source: string; // de dónde los sacamos, para decírselo al usuario
}

// Lee un JSON sin reventar si está mal formado.
function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

// Mira qué tipo de proyecto es y propone sus comandos de build/lint/test.
function detectCommands(root: string): DetectedCommands {
  const pkg = readJson(join(root, "package.json"));
  if (pkg) {
    // El lockfile delata qué gestor de paquetes usa el proyecto.
    const pm = existsSync(join(root, "pnpm-lock.yaml"))
      ? "pnpm"
      : existsSync(join(root, "yarn.lock"))
        ? "yarn"
        : "npm";
    const scripts = (pkg.scripts ?? {}) as Record<string, string>;
    const run = (s: string) => (pm === "npm" && s === "test" ? "npm test" : `${pm} run ${s}`);
    return {
      build: scripts.build ? run("build") : undefined,
      lint: scripts.lint ? run("lint") : undefined,
      test: scripts.test ? run("test") : undefined,
      source: `package.json (${pm})`,
    };
  }

  const composer = readJson(join(root, "composer.json"));
  if (composer) {
    const scripts = (composer.scripts ?? {}) as Record<string, unknown>;
    return {
      build: undefined,
      lint: scripts.lint ? "composer lint" : undefined,
      test: scripts.test ? "composer test" : undefined,
      source: "composer.json",
    };
  }

  return { source: "ninguno (proyecto no reconocido)" };
}

// La rama principal: la que apunta origin/HEAD; si no hay remoto, la rama actual.
function detectBaseBranch(root: string): string {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    return git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
  } catch {
    try {
      return git("branch", "--show-current") || "main";
    } catch {
      return "main";
    }
  }
}

// Una línea de comando en YAML: si no se detectó, queda comentada como pista.
function commandLine(name: string, value: string | undefined): string {
  return value ? `  ${name}: ${JSON.stringify(value)}` : `  # ${name}: ""   # no detectado`;
}

function projectTemplate(baseBranch: string, cmds: DetectedCommands): string {
  return `# Configuración de nexa para este proyecto.
# Este archivo SE VERSIONA en git: nunca pongas secretos aquí.

# Rama contra la que se crean las ramas de cada task y los PRs.
base_branch: ${baseBranch}

# Comandos que \`nexa task check\` corre para verificar el trabajo.
# Detectados desde: ${cmds.source}
commands:
${commandLine("build", cmds.build)}
${commandLine("lint", cmds.lint)}
${commandLine("test", cmds.test)}

# (Opcional) Límites. coder_minutes: hasta cuánto puede trabajar el coder en un intento antes
# de que nexa lo corte (por defecto 15). Súbelo si el proyecto tarda en instalar o compilar.
# limits:
#   coder_minutes: 15

# (Opcional) Sobrescribe qué agente/modelo usa cada rol SOLO en este proyecto.
# Cada rol se reemplaza completo. Agentes definidos en ~/.config/nexa/config.yml
# roles:
#   coder: { agent: codex }
#   reviewer: { agent: claude, model: opus }
`;
}

const GLOBAL_TEMPLATE = `# Configuración global de nexa (de TU máquina; no va en git).
# Todo lo que no definas aquí sale de los valores por defecto de nexa.

# Cómo invocar cada CLI de IA. Placeholders:
#   {prompt}           instrucciones que nexa genera
#   {model_flag}       se reemplaza por model_flag (con {model}) o desaparece si no hay modelo
#   {permission_flag}  se reemplaza por permissions.<nivel> o desaparece si el rol no pide llaves
# Niveles de permiso (qué nivel recibe cada rol lo decide nexa, no esta config):
#   write = leer el proyecto y escribir archivos · full = además ejecutar comandos
agents:
  claude:
    interactive: "claude {model_flag} {prompt}"
    headless: "claude -p {model_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"
    permissions:
      write: "--permission-mode acceptEdits"
      full: "--permission-mode bypassPermissions"
    # default_model: sonnet
  codex:
    interactive: "codex {model_flag} {prompt}"
    headless: "codex exec {model_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"
    permissions:
      write: "--sandbox workspace-write"
      full: "--sandbox danger-full-access"
  opencode:
    interactive: "opencode {model_flag} --prompt {prompt}"
    headless: "opencode run {model_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"   # formato proveedor/modelo
    permissions:
      write: "--auto"   # opencode no distingue niveles desde la línea de comandos
      full: "--auto"

# Qué agente (y opcionalmente qué modelo) usa cada rol, por defecto.
# Para usar otro agente en todo (por ejemplo codex), cambia "claude" en estas 4 líneas.
# El reviewer puede ser el mismo agente que el coder: corre en una sesión nueva, sin ver
# el razonamiento del coder, así que revisa con ojos frescos.
# Prioridad del modelo: roles.<rol>.model > agents.<agente>.default_model > default del CLI.
roles:
  planner: { agent: claude }
  spec_writer: { agent: claude }
  coder: { agent: claude }
  reviewer: { agent: claude }
`;

export function runInit(opts: { force?: boolean }): void {
  const root = findRepoRoot();
  if (!root) {
    throw new ConfigError("No estás dentro de un repo git. Corre `git init` primero (nexa trabaja con ramas y PRs).");
  }

  // 1) Config del proyecto
  const projectFile = join(root, PROJECT_CONFIG_FILE);
  if (existsSync(projectFile) && !opts.force) {
    console.log(`= ${projectFile} ya existe (usa --force para sobrescribirlo)`);
  } else {
    const cmds = detectCommands(root);
    writeFileSync(projectFile, projectTemplate(detectBaseBranch(root), cmds));
    console.log(`+ Creado ${projectFile}  (comandos detectados desde: ${cmds.source})`);
  }

  // 2) Los borradores de nexa (.nexa/) nunca se suben a git
  if (ensureGitignored(root)) console.log("+ Agregado .nexa/ a .gitignore");

  // 3) Config global (solo si no existe: nunca pisamos tus cambios)
  const globalFile = globalConfigPath();
  if (existsSync(globalFile)) {
    console.log(`= ${globalFile} ya existe, no se toca`);
  } else {
    mkdirSync(dirname(globalFile), { recursive: true });
    writeFileSync(globalFile, GLOBAL_TEMPLATE);
    console.log(`+ Creado ${globalFile}`);
  }

  console.log("\nRevisa los archivos y luego corre `nexa config` para ver la configuración final.");
}
