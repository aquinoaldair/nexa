// `nexa init`: crea .nexa.yml en el repo actual (con las recetas por stack de project/detect.ts)
// y, si falta, la config global con los agentes por defecto.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigError } from "../errors.js";
import { findRepoRoot, globalConfigPath, PROJECT_CONFIG_FILE } from "../config/paths.js";
import { detectProject, type Detection } from "../project/detect.js";
import { ensureGitignored } from "../tasks/drafts.js";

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

function envComment(env: Detection["env"]): string {
  if (env === "example") {
    return `
#          El .env de la mesa se arma desde .env.example: tu .env real no llega a donde trabaja la IA.`;
  }
  if (env === "copy") {
    return `
#          OJO: copia tu .env a la mesa, donde trabaja la IA. Si tiene secretos reales, mejor crea
#          un .env.example con valores falsos y vuelve a correr \`nexa init --force\`.`;
  }
  return "";
}

function projectTemplate(baseBranch: string, d: Detection): string {
  return `# Configuración de nexa para este proyecto.
# Este archivo SE VERSIONA en git: nunca pongas secretos aquí.

# Rama contra la que se crean las ramas de cada task y los PRs.
base_branch: ${baseBranch}

# Comandos del proyecto. Detectado: ${d.stacks.length ? d.stacks.join(" + ") : "ningún stack conocido"}
#   setup: prepara la mesa de trabajo de cada task (la mesa solo trae lo que está en git:
#          dependencias, .env y demás hay que instalarlos o copiarlos). Corre al abrir el task
#          y otra vez cuando cambian los archivos de dependencias. $NEXA_REPO_ROOT es tu carpeta.${envComment(d.env)}
#   build, lint, test: lo que \`nexa task check\` corre para verificar el trabajo.
commands:
${commandLine("setup", d.setup)}
${commandLine("build", d.build)}
${commandLine("lint", d.lint)}
${commandLine("test", d.test)}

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
  let warnings: string[] = [];
  if (existsSync(projectFile) && !opts.force) {
    console.log(`= ${projectFile} ya existe (usa --force para sobrescribirlo)`);
  } else {
    const detection = detectProject(root);
    writeFileSync(projectFile, projectTemplate(detectBaseBranch(root), detection));
    const stack = detection.stacks.length ? detection.stacks.join(" + ") : "ningún stack conocido";
    console.log(`+ Creado ${projectFile}  (detectado: ${stack})`);
    warnings = detection.warnings;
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

  if (warnings.length) {
    console.log("\nAntes de tu primer task:");
    for (const w of warnings) console.log(`  ⚠ ${w}`);
  }
  console.log("\nRevisa los archivos y luego corre `nexa config` para ver la configuración final.");
}
