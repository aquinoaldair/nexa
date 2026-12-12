// `nexa init`: crea .nexa.yml en el repo actual (detectando comandos) y, si falta,
// la config global con los agentes por defecto.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigError } from "../errors.js";
import { findRepoRoot, globalConfigPath, PROJECT_CONFIG_FILE } from "../config/paths.js";
import { ensureGitignored } from "../tasks/drafts.js";

export interface DetectedCommands {
  setup?: string;
  build?: string;
  lint?: string;
  test?: string;
  copiesEnv: boolean; // setup copia el .env de tu carpeta principal (para avisarlo en el archivo)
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

// Mira qué tipo de proyecto es y propone sus comandos. Un proyecto puede tener varias partes
// (Laravel trae composer.json Y package.json), así que se combinan en vez de quedarse con la primera.
export function detectCommands(root: string): DetectedCommands {
  const has = (f: string) => existsSync(join(root, f));
  const setup: string[] = [];
  const sources: string[] = [];
  let build: string | undefined;
  let lint: string | undefined;
  let test: string | undefined;

  // PHP / Laravel
  const composer = readJson(join(root, "composer.json"));
  if (composer) {
    sources.push("composer.json");
    setup.push("composer install");
    const scripts = (composer.scripts ?? {}) as Record<string, unknown>;
    if (has("artisan")) test = "php artisan test";
    else if (scripts.test) test = "composer test";
    if (scripts.lint) lint = "composer lint";
  }

  // JavaScript / TypeScript (React, Vue, Node...)
  const pkg = readJson(join(root, "package.json"));
  if (pkg) {
    // El lockfile delata qué gestor de paquetes usa el proyecto.
    const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
    sources.push(`package.json (${pm})`);
    setup.push(
      pm === "pnpm"
        ? "pnpm install --frozen-lockfile"
        : pm === "yarn"
          ? "yarn install --frozen-lockfile"
          : has("package-lock.json")
            ? "npm ci"
            : "npm install",
    );
    const scripts = (pkg.scripts ?? {}) as Record<string, string>;
    const run = (s: string) => (pm === "npm" && s === "test" ? "npm test" : `${pm} run ${s}`);
    if (scripts.build) build = run("build");
    if (scripts.lint && !lint) lint = run("lint");
    if (scripts.test && !test) test = run("test");
  }

  // Flutter / Dart
  if (has("pubspec.yaml")) {
    sources.push("pubspec.yaml");
    setup.push("flutter pub get");
    lint ??= "flutter analyze";
    test ??= "flutter test";
  }

  // Un .env que git ignora no llega a la mesa: se copia desde tu carpeta principal.
  const copiesEnv = has(".env") && isGitignored(root, ".env");
  if (copiesEnv) setup.push('cp "$NEXA_REPO_ROOT/.env" .env');

  return {
    setup: setup.length ? setup.join(" && ") : undefined,
    build,
    lint,
    test,
    copiesEnv,
    source: sources.length ? sources.join(" + ") : "ninguno (proyecto no reconocido)",
  };
}

function isGitignored(root: string, file: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "--quiet", file], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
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

# Comandos del proyecto. Detectados desde: ${cmds.source}
#   setup: prepara la mesa de trabajo de cada task (la mesa solo trae lo que está en git:
#          dependencias, .env y demás hay que instalarlos o copiarlos). Corre al abrir el task
#          y otra vez cuando cambian los archivos de dependencias. $NEXA_REPO_ROOT es tu carpeta.${
    cmds.copiesEnv
      ? `
#          OJO: copia tu .env a la mesa, donde trabaja la IA. Si tiene secretos reales, mejor usa
#          un .env de pruebas con valores falsos.`
      : ""
  }
#   build, lint, test: lo que \`nexa task check\` corre para verificar el trabajo.
commands:
${commandLine("setup", cmds.setup)}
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
