// `nexa init`: crea .nexa.yml en el repo actual (con las recetas por stack de project/detect.ts)
// y, si falta, la config global con los agentes por defecto.

import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigError } from "../errors.js";
import { tryRun } from "../exec.js";
import { findRepoRoot, globalConfigPath, PROJECT_CONFIG_FILE } from "../config/paths.js";
import { forgeFromHost, parseRemote } from "../forge/remote.js";
import type { ForgeKind } from "../forge/types.js";
import { detectProject, toolOnPath, type Detection } from "../project/detect.js";
import { coverageSummary } from "../project/coverage.js";
import { usesDockerMark } from "../project/docker-run.js";
import { readComposeConfig } from "../project/docker-tests.js";
import { copiedNetworks, findNetworkFixes, NETWORK_VAR } from "../project/fixed-networks.js";
import { acquireTaskServices, releaseTaskServices } from "../project/task-services.js";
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

// La forja, por el remoto origin. host: para decir cuál no se pudo reconocer.
interface ForgeGuess {
  kind: ForgeKind | null;
  host: string | null;
  bySession?: boolean; // se supo porque tienes sesión de glab o gh en ese host, no por su nombre
}

// Un GitLab propio con otro nombre (vcs.empresa.com) no se delata solo: si glab (o gh, para un
// GitHub Enterprise) tiene sesión en ese host, es de esa forja.
function detectForge(root: string): ForgeGuess {
  const url = tryRun("git", ["remote", "get-url", "origin"], { cwd: root });
  const remote = url ? parseRemote(url) : null;
  if (!remote) return { kind: null, host: null };
  const byName = forgeFromHost(remote.host);
  if (byName) return { kind: byName, host: remote.host };
  if (tryRun("glab", ["auth", "status", "--hostname", remote.host]) !== null) return { kind: "gitlab", host: remote.host, bySession: true };
  if (tryRun("gh", ["auth", "status", "--hostname", remote.host]) !== null) return { kind: "github", host: remote.host, bySession: true };
  return { kind: null, host: remote.host };
}

function forgeLines(f: ForgeGuess): string {
  const head = "# Dónde viven los issues y los PRs (MRs en GitLab): github o gitlab (gitlab.com o uno propio).";
  if (f.kind) {
    const how = f.bySession ? `tienes sesión de ${f.kind === "gitlab" ? "glab" : "gh"} en ${f.host}` : `por el remoto origin (${f.host})`;
    return `${head}\n# Detectado: ${how}.\nforge: ${f.kind}`;
  }
  if (f.host) return `${head}\n# No pude saber por el nombre si ${f.host} es GitHub o GitLab: escríbelo aquí.\n# forge: gitlab`;
  return `${head}\n# Este repo todavía no tiene remoto origin: agrégalo y escribe aquí cuál es.\n# forge: github`;
}

// Lo que falta para hablar con la forja: su CLI instalada (la sesión la revisa task open).
function forgeWarnings(f: ForgeGuess): string[] {
  if (!f.kind && f.host) {
    return [
      `No sé si ${f.host} es GitHub o GitLab: pon \`forge: github\` o \`forge: gitlab\` en .nexa.yml ` +
        `(o entra con \`glab auth login --hostname ${f.host}\` y vuelve a correr \`nexa init --force\`).`,
    ];
  }
  if (f.kind === "gitlab" && !toolOnPath("glab")) {
    return [`El proyecto está en GitLab y no encontré glab, la CLI de GitLab. Instálala y entra con: glab auth login --hostname ${f.host}`];
  }
  if (f.kind === "github" && !toolOnPath("gh")) return ["El proyecto está en GitHub y no encontré gh. Instálalo y entra con: gh auth login"];
  return [];
}

// La sección docker: si los comandos de PHP corren en la imagen del proyecto. Vacía si no.
function dockerLines(d: Detection): string {
  if (!d.docker) return "";
  const lines = [
    "",
    `# Los comandos con {docker} corren en un contenedor desechable con la imagen de tu servicio`,
    `# "${d.dockerService?.name}" de Docker Compose: el mismo PHP y las mismas extensiones que producción, no los`,
    "# de tu máquina. nexa cambia {docker} por el `docker run` completo: con tu usuario, el worktree del task",
    "# montado y la caché de composer. Sin el entrypoint de la imagen (suele preparar el servidor):",
    "# pon `entrypoint: true` si tu imagen lo necesita para correr comandos.",
    "docker:",
    `  image: ${JSON.stringify(d.docker.image)}`,
    `  workdir: ${JSON.stringify(d.docker.workdir)}`,
  ];
  if (d.docker.network) lines.push(`  network: ${JSON.stringify(d.docker.network)}`);
  if (d.docker.services?.length) {
    lines.push(
      "  # Las pruebas hablan con estos servicios. Cada task usa su propia copia: vacía, en una red solo",
      "  # suya, sin tocar tu base de desarrollo. Así dos tasks pueden probar al mismo tiempo.",
      `  services: [${d.docker.services.map((s) => JSON.stringify(s)).join(", ")}]`,
    );
  }
  if (d.docker.databases?.length) {
    lines.push(`  databases: [${d.docker.databases.map((s) => JSON.stringify(s)).join(", ")}]   # nexa las crea en cada copia`);
  }
  return `${lines.join("\n")}\n`;
}

// Una línea de comando en YAML: si no se detectó, queda comentada como pista.
function commandLine(name: string, value: string | undefined): string {
  return value ? `  ${name}: ${JSON.stringify(value)}` : `  # ${name}: ""   # no detectado`;
}

function envComment(env: Detection["env"]): string {
  if (env === "example") {
    return `
#          El .env del worktree se arma desde .env.example: tu .env real no llega a donde trabaja la IA.`;
  }
  if (env === "copy") {
    return `
#          OJO: copia tu .env al worktree, donde trabaja la IA. Si tiene secretos reales, mejor crea
#          un .env.example con valores falsos y vuelve a correr \`nexa init --force\`.`;
  }
  return "";
}

function projectTemplate(baseBranch: string, d: Detection, forge: ForgeGuess): string {
  return `# Configuración de nexa para este proyecto.
# Este archivo SE VERSIONA en git: nunca pongas secretos aquí.

# Rama contra la que se crean las ramas de cada task y los PRs.
base_branch: ${baseBranch}

${forgeLines(forge)}
${dockerLines(d)}
# Comandos del proyecto. Detectado: ${d.stacks.length ? d.stacks.join(" + ") : "ningún stack conocido"}
#   setup: prepara el worktree de cada task (el worktree solo trae lo que está en git:
#          dependencias, .env y demás hay que instalarlos o copiarlos). Corre al abrir el task
#          y otra vez cuando cambian los archivos de dependencias. $NEXA_REPO_ROOT es tu carpeta.${envComment(d.env)}
#   build, lint, test: lo que \`nexa task check\` corre para verificar el trabajo.
#   e2e:  pruebas de navegador (Playwright, Cypress…): abren la app en un navegador real. Con ellas,
#         lo que se ve o se hace en la página es un criterio de la spec y no una revisión manual.
#         Deben levantar la app con el código de la carpeta donde se corren (el worktree del task).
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

# Quién usa nexa en esta máquina:
#   dev      (por defecto) programas: la entrevista puede hablar de código y task open prepara el worktree
#   product  no programas (PM, producto): la entrevista habla de la tarea, sin tecnicismos, y task open
#            crea el issue y la rama con la spec; quien programa lo corre después con nexa task run
# profile: product

# commander: si un proyecto lo pide (commander: en su .nexa.yml), task open crea ahí la tarea.
# La URL de su servidor MCP lleva tu llave: va aquí, nunca en .nexa.yml.
# commander:
#   url: https://<tu-commander>/<tu-llave>/mcp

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

// Lo que falta para correr los comandos con {docker}: la imagen (para todos) y, si las pruebas hablan
// con servicios de compose, esos servicios encendidos y su red (solo para las pruebas).
export function dockerMissing(root: string, d: Detection): { image: string | null; services: string | null } {
  if (!d.docker || !d.dockerService) return { image: null, services: null };
  const image =
    tryRun("docker", ["image", "inspect", d.docker.image]) === null
      ? `la imagen ${d.docker.image}: créala con \`docker compose build ${d.dockerService.name}\``
      : null;
  let services: string | null = null;
  if (d.docker.network) {
    const running = (tryRun("docker", ["compose", "ps", "--status", "running", "--services"], { cwd: root }) ?? "").split("\n");
    const off = d.dockerService.hosts.filter((h) => !running.includes(h));
    if (off.length || tryRun("docker", ["network", "inspect", d.docker.network]) === null) {
      services = `${off.length ? `encender ${off.join(", ")}` : `la red ${d.docker.network}`}: corre \`docker compose up -d\``;
    }
  }
  return { image, services };
}

// Lo que se le dice a quien corre init cuando un comando ya falla en su carpeta.
const FAILS_ALREADY: Record<string, string> = {
  build:
    "El build ya falla en tu carpeta, antes de que el coder toque nada: cada intento fallaría por eso. " +
    "Arréglalo, o corrige `build:` en .nexa.yml, antes de tu primer task.",
  lint:
    "El lint ya falla en tu carpeta, antes de que el coder toque nada: cada intento fallaría por archivos " +
    "que no tocó. Arréglalo primero (por ejemplo, corre el formateador una vez y haz commit) o comenta " +
    "`lint:` en .nexa.yml.",
  test: "Arregla el comando en `test:` de .nexa.yml, o las pruebas, antes de tu primer task.",
};

// Una salida de una sola línea enorme (como el JSON de Pint) no cabe en la terminal.
const clip = (text: string, max = 200) =>
  text
    .split("\n")
    .map((l) => (l.length > max ? `${l.slice(0, max)}…` : l))
    .join("\n");

// Lo último de init: correr build, lint y pruebas una vez con los comandos propuestos. Lo que da
// confianza no es haberlos detectado, sino verlos funcionar; y si alguno ya falla en tu carpeta,
// mejor saberlo ahora que en cada intento del coder. (e2e no: es lento y levanta la app.)
async function verifyCommands(root: string, d: Detection): Promise<void> {
  const checks = (["build", "lint", "test"] as const).filter((name) => d[name]);
  if (!checks.length) return;
  console.log("\nComprobar los comandos:");
  for (const name of checks) console.log(`  ${name}: ${d[name]}`);

  // Lo que corre en Docker necesita la imagen; las pruebas, además, los servicios con los que hablan.
  const missing = dockerMissing(root, d);
  const blocked = (name: "build" | "lint" | "test") =>
    (missing.image !== null && usesDockerMark(d[name]!)) || (name === "test" && missing.services !== null);
  const runnable = checks.filter((name) => !blocked(name));
  if (missing.image || missing.services) {
    console.log(`  Antes de poder correr ${checks.filter(blocked).join(", ")} falta:`);
    for (const m of [missing.image, missing.services]) if (m) console.log(`    - ${m}`);
  }
  if (!runnable.length) return;
  if (!process.stdin.isTTY) {
    console.log("  Compruébalos corriéndolos en esta carpeta.");
    return;
  }
  const what = runnable.length === 1 ? (runnable[0] === "test" ? "las pruebas" : runnable[0]) : `${runnable.slice(0, -1).join(", ")} y ${runnable.at(-1) === "test" ? "las pruebas" : runnable.at(-1)}`;
  if (!(await confirmYes(`  ¿Corro ${what} una vez para comprobarlo?`))) return;
  // Las pruebas, como en un task: con su propia copia de los servicios (docker.services).
  let docker = d.docker;
  let acquired = false;
  try {
    for (const name of runnable) {
      if (name === "test" && d.docker?.services?.length) {
        try {
          docker = acquireTaskServices(root, d.docker, "init");
          acquired = true;
        } catch (e) {
          console.log(`  ✗ test: ${(e as Error).message}`);
          continue;
        }
      }
      const r = runProjectCommand(root, name, d[name]!, join(root, NEXA_DIR, "init"), docker);
      const secs = r.detail.split(" · ").pop();
      if (r.ok) console.log(`  ✓ ${name} (${secs})`);
      else console.log(`  ✗ ${name}: ${clip(r.detail)}\n  ${FAILS_ALREADY[name]}`);
    }
  } finally {
    if (acquired) releaseTaskServices(root, d.docker, "init");
  }
}

// Los scripts del proyecto que lanzan contenedores en la red de tus contenedores de desarrollo (como
// unas pruebas de navegador): en un task usarían tu base de desarrollo y no su copia. nexa los cambia
// para que usen la red de la copia, y corridos a mano sigan igual. Pregunta una vez: es código tuyo.
async function fixScriptNetworks(root: string, d: Detection): Promise<void> {
  if (!d.docker?.services?.length) return;
  const compose = readComposeConfig(root);
  if (!compose) return;
  const names = copiedNetworks(compose, d.docker.services);
  const commands = [d.setup, d.build, d.lint, d.test, d.e2e].filter((c): c is string => !!c);
  const fixes = findNetworkFixes(root, commands, names);
  if (!fixes.length) return;

  const nets = names.join(", ");
  const toChange = fixes.filter((f) => f.changes.length);
  console.log(`\nScripts que usarían tu base de desarrollo (red ${nets}) y no la copia de cada task:`);
  for (const f of toChange) {
    console.log(`  ${f.file}`);
    for (const c of f.changes) console.log(`    antes:  ${c.before}\n    ahora:  ${c.after}`);
  }
  for (const f of fixes.filter((f) => f.manual.length)) {
    const make = f.file === "Makefile";
    console.log(`  ${f.file}: cámbialo a mano, nexa no lo puede cambiar con seguridad:`);
    for (const l of f.manual) console.log(`    ${l}`);
    console.log(`    → la red como "${make ? "$$" : "$"}{${NETWORK_VAR}:-${names[0]}}"${make ? " (en un Makefile, $ se escribe $$)" : ""}`);
  }
  if (!toChange.length) return;
  console.log("  Con el cambio, en cada task usan la red de su copia; si los corres a mano, siguen igual.");
  if (!process.stdin.isTTY) {
    console.log("  Haz ese cambio antes de correr dos tasks al mismo tiempo.");
    return;
  }
  if (!(await confirmYes("  ¿Lo cambio?"))) {
    console.log("  Sin el cambio, en un task esos scripts usan tu base de desarrollo, y dos tasks se la pisan.");
    return;
  }
  for (const f of toChange) {
    writeFileSync(join(root, f.file), f.text!);
    console.log(`  ✓ Cambiado ${f.file} (revísalo con git diff)`);
  }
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
    const forge = detectForge(root);
    writeFileSync(projectFile, projectTemplate(detectBaseBranch(root), detection, forge));
    const stack = detection.stacks.length ? detection.stacks.join(" + ") : "ningún stack conocido";
    console.log(`+ Creado ${projectFile}  (detectado: ${stack})`);
    warnings = [...forgeWarnings(forge), ...detection.warnings];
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
  if (detection) {
    await fixScriptNetworks(root, detection);
    await verifyCommands(root, detection);
    console.log(`\n${coverageSummary(detection).join("\n")}`);
  }
  console.log("\nRevisa los archivos y luego corre `nexa config` para ver la configuración final.");
}
