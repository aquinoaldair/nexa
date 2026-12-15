// `nexa init`: crea .nexa.yml en el repo actual (con las recetas por stack de project/detect.ts)
// y, si falta, la config global con los agentes por defecto.

import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigError } from "../errors.js";
import { tryRun } from "../exec.js";
import { findRepoRoot, globalConfigPath, PROJECT_CONFIG_FILE } from "../config/paths.js";
import { detectProject, type Detection } from "../project/detect.js";
import { ensureGitignored, NEXA_DIR } from "../tasks/drafts.js";
import { runProjectCommand } from "../tasks/project-command.js";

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
#   e2e:  pruebas de navegador (Playwright, Cypress…): abren la app en un navegador real. Con ellas,
#         lo que se ve o se hace en la página es un criterio del plano y no una revisión manual.
#         Deben levantar la app con el código de la carpeta donde se corren (la mesa del task).
commands:
${commandLine("setup", d.setup)}
${commandLine("build", d.build)}
${commandLine("lint", d.lint)}
${commandLine("test", d.test)}
${commandLine("e2e", d.e2e)}

# (Opcional) Límites. coder_minutes: hasta cuánto puede trabajar el coder en un intento antes
# de que nexa lo corte (por defecto 15). Súbelo si el proyecto tarda en instalar o compilar.
# limits:
#   coder_minutes: 15

# (Opcional) Sobrescribe qué agente, modelo y esfuerzo usa cada rol SOLO en este proyecto.
# Cada rol se reemplaza completo. Agentes definidos en ~/.config/nexa/config.yml
# roles:
#   coder: { agent: codex, effort: high }
#   reviewer: { agent: claude, model: opus, effort: xhigh }
`;
}

const GLOBAL_TEMPLATE = `# Configuración global de nexa (de TU máquina; no va en git).
# Todo lo que no definas aquí sale de los valores por defecto de nexa.

# Cómo invocar cada CLI de IA. Placeholders:
#   {prompt}           instrucciones que nexa genera
#   {model_flag}       se reemplaza por model_flag (con {model}) o desaparece si no hay modelo
#   {effort_flag}      se reemplaza por effort_flag (con {effort}) o desaparece si no hay esfuerzo
#   {permission_flag}  se reemplaza por permissions.<nivel> o desaparece si el rol no pide llaves
# Niveles de permiso (qué nivel recibe cada rol lo decide nexa, no esta config):
#   write = leer el proyecto y escribir archivos · full = además ejecutar comandos
agents:
  claude:
    interactive: "claude {model_flag} {effort_flag} {prompt}"
    headless: "claude -p {model_flag} {effort_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"
    effort_flag: "--effort {effort}"   # low, medium, high, xhigh, max
    permissions:
      write: "--permission-mode acceptEdits"
      full: "--permission-mode bypassPermissions"
    # default_model: sonnet
  codex:
    interactive: "codex {model_flag} {effort_flag} {prompt}"
    headless: "codex exec {model_flag} {effort_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"
    effort_flag: "-c model_reasoning_effort={effort}"   # minimal, low, medium, high, xhigh
    permissions:
      write: "--sandbox workspace-write"
      full: "--sandbox danger-full-access"
  opencode:
    interactive: "opencode {model_flag} --prompt {prompt}"
    headless: "opencode run {model_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"   # formato proveedor/modelo; el esfuerzo va en el modelo: proveedor/modelo#variante
    permissions:
      write: "--auto"   # opencode no distingue niveles desde la línea de comandos
      full: "--auto"

# Qué agente, modelo y esfuerzo usa cada rol, por defecto.
# Para usar otro agente en todo (por ejemplo codex), cambia "claude" en estas 4 líneas.
# El reviewer puede ser el mismo agente que el coder: corre en una sesión nueva, sin ver
# el razonamiento del coder, así que revisa con ojos frescos.
# Prioridad del modelo: roles.<rol>.model > agents.<agente>.default_model > default del CLI.
# effort: cuánto razona la IA (minimal, low, medium, high, xhigh, max; cada agente acepta los suyos).
# Si un rol no dice effort, nexa usa: planner y spec_writer xhigh, coder y reviewer high.
# Ejemplo con modelo: coder: { agent: claude, model: opus, effort: high }
roles:
  planner: { agent: claude, effort: xhigh }
  spec_writer: { agent: claude, effort: xhigh }
  coder: { agent: claude, effort: high }
  reviewer: { agent: claude, effort: high }
`;

// Pregunta sí/no; Enter es "sí".
async function confirmYes(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [S/n] `);
  rl.close();
  return !/^n(o)?$/i.test(answer.trim());
}

// Lo que falta para que las pruebas en Docker puedan correr: la imagen, la red y los servicios
// con los que hablan, encendidos.
export function dockerTestsMissing(root: string, d: Detection): string[] {
  const plan = d.testDocker;
  if (!plan) return [];
  const missing: string[] = [];
  if (tryRun("docker", ["image", "inspect", plan.image]) === null) {
    missing.push(`la imagen ${plan.image}: créala con \`docker compose build ${plan.service}\``);
  }
  const running = (tryRun("docker", ["compose", "ps", "--status", "running", "--services"], { cwd: root }) ?? "").split("\n");
  const off = plan.hosts.filter((h) => !running.includes(h));
  if (off.length || tryRun("docker", ["network", "inspect", plan.network]) === null) {
    missing.push(`${off.length ? `encender ${off.join(", ")}` : `la red ${plan.network}`}: corre \`docker compose up -d\``);
  }
  return missing;
}

// Lo último de init: correr las pruebas una vez con el comando propuesto. Lo que da confianza no
// es haber detectado el comando, sino verlo funcionar.
async function verifyTests(root: string, d: Detection): Promise<void> {
  if (!d.test) return;
  console.log(`\nComprobar el comando de pruebas:\n  ${d.test}`);
  const missing = dockerTestsMissing(root, d);
  if (missing.length) {
    console.log("  Antes de poder correrlas falta:");
    for (const m of missing) console.log(`    - ${m}`);
    console.log("  Luego compruébalas corriendo ese comando en esta carpeta.");
    return;
  }
  if (!process.stdin.isTTY) {
    console.log("  Compruébalas corriendo ese comando en esta carpeta.");
    return;
  }
  if (!(await confirmYes("  ¿Corro las pruebas una vez para comprobarlo?"))) return;
  const r = runProjectCommand(root, "test", d.test, join(root, NEXA_DIR, "init"));
  console.log(r.ok ? `  ✓ Las pruebas pasan (${r.detail.split(" · ").pop()})` : `  ✗ ${r.detail}\n  Arregla el comando en \`test:\` de .nexa.yml, o las pruebas, antes de tu primer task.`);
}

export async function runInit(opts: { force?: boolean }): Promise<void> {
  const root = findRepoRoot();
  if (!root) {
    throw new ConfigError("No estás dentro de un repo git. Corre `git init` primero (nexa trabaja con ramas y PRs).");
  }

  // 1) Config del proyecto
  const projectFile = join(root, PROJECT_CONFIG_FILE);
  let warnings: string[] = [];
  let detection: Detection | undefined;
  if (existsSync(projectFile) && !opts.force) {
    console.log(`= ${projectFile} ya existe (usa --force para sobrescribirlo)`);
  } else {
    detection = detectProject(root);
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
  if (detection) await verifyTests(root, detection);
  console.log("\nRevisa los archivos y luego corre `nexa config` para ver la configuración final.");
}
