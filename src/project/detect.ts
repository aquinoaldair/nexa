// Proponer los comandos de .nexa.yml mirando el proyecto, sin preguntarte nada.
//
// La idea es "conectar y listo": nexa reconoce el stack (como una computadora reconoce una
// impresora) y escribe la configuración que ese stack necesita. Solo propone lo que de verdad
// existe en el proyecto (no `php artisan test` si no hay PHPUnit) y te avisa de lo que falta.
//
// Lo que nexa sabe de cada stack vive en src/recipes/, una receta por archivo. Este módulo no sabe
// de ningún stack: le pasa el proyecto a cada receta (solo lectura), junta lo que aportan y hace lo
// que no es puro (revisar si las pruebas borrarían tu base, si tienen que correr en Docker, qué
// herramientas faltan en tu máquina).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, isAbsolute, join, normalize } from "node:path";
import { RECIPES } from "../recipes/index.js";
import type { Contribution, Json, PhpExtension, Project } from "../recipes/types.js";
import { tryRun } from "../exec.js";
import type { Suggestion } from "../recipes/types.js";
import { DOCKER_MARK, type DockerRuntime } from "./docker-run.js";
import { composeHostsUsed, phpService, readComposeConfig, sharedDevDatabase, testEnvironment, type ComposeConfig } from "./docker-tests.js";

export interface Detection {
  stacks: string[]; // lo que se reconoció, para decírtelo: ["Laravel 12", "Vite (npm)"]
  setup?: string;
  build?: string;
  lint?: string;
  test?: string;
  e2e?: string; // pruebas de navegador (Playwright o Cypress)
  // De dónde sale el .env del worktree: "example" = se arma desde .env.example (tu .env real no
  // llega), "copy" = se copia tu .env (no hay ejemplo del que partir).
  env?: "example" | "copy";
  // Si los comandos de PHP corren en Docker (con {docker}): la imagen y su carpeta, para `docker:` de
  // .nexa.yml. La red, solo si las pruebas hablan con servicios de Docker Compose.
  docker?: DockerRuntime;
  // De qué servicio de compose sale la imagen y con cuáles hablan las pruebas (para comprobar que
  // la imagen exista y esos servicios estén encendidos).
  dockerService?: { name: string; hosts: string[] };
  warnings: string[]; // lo que falta o conviene revisar, en palabras simples
  // Lo que le falta al proyecto para que nexa compruebe cada task de punta a punta, con la idea del
  // task que lo agrega (lista para `nexa task new`). En orden: pruebas, navegador, lint.
  suggestions: Recommended[];
  testsLookedFor?: string; // qué buscó cuando no encontró pruebas: "PHPUnit y Pest"
  testsUnsafe?: boolean; // encontró pruebas, pero borrarían la base de desarrollo
}

export interface Recommended {
  check: "test" | "lint" | "e2e";
  what: string; // "Pruebas del servidor"
  task: string; // la idea completa, con el comando que debe quedar en .nexa.yml
}

const CHECK_ORDER = ["test", "e2e", "lint"] as const;

// La idea del task, terminada con lo que debe quedar en .nexa.yml: así la revisión del mismo task ya
// corre lo nuevo (lee el .nexa.yml de la rama).
function recommended(s: Suggestion, command: string | undefined): Recommended {
  const tail = !command
    ? `Pon en ${s.check}: de .nexa.yml el comando que las corre.`
    : s.check === "test"
      ? `Pon "${command}" en test: de .nexa.yml (si ya hay un comando, agrégalo con &&).`
      : `Pon "${command}" en ${s.check}: de .nexa.yml.`;
  return { check: s.check, what: s.what, task: `${s.task} ${tail}` };
}

export interface DetectOptions {
  // ¿Está instalada esta herramienta en tu máquina? (para las pruebas se reemplaza)
  hasTool?: (name: string) => boolean;
  // La configuración final de Docker Compose (para las pruebas se reemplaza)
  composeConfig?: (root: string) => ComposeConfig | null;
  // Las extensiones que tiene tu PHP y su versión (para las pruebas se reemplaza)
  phpInfo?: () => PhpInfo | null;
}

// Busca la herramienta en el PATH, sin ejecutarla.
export function toolOnPath(name: string): boolean {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir && existsSync(join(dir, name)));
}

function isGitignored(root: string, file: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "--quiet", file], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export interface PhpInfo {
  version: string; // "8.4"
  extensions: string[]; // como las lista `php -m`
}

// Lo que dice `php -m` de tu PHP, o null si no hay php.
function readPhpInfo(): PhpInfo | null {
  const modules = tryRun("php", ["-m"]);
  const version = tryRun("php", ["-r", 'echo PHP_MAJOR_VERSION . "." . PHP_MINOR_VERSION;']);
  if (modules === null || version === null) return null;
  const extensions = modules.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("["));
  return { version: version.trim(), extensions };
}

// "Zend OPcache", "zend-opcache" y "zend_opcache" son la misma.
const normExt = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, "_");

// El paquete de Debian/Ubuntu que trae cada extensión, cuando no se llama igual.
const APT_PACKAGE: Record<string, string> = {
  pdo_mysql: "mysql",
  mysqli: "mysql",
  pdo_sqlite: "sqlite3",
  pdo_pgsql: "pgsql",
  dom: "xml",
  simplexml: "xml",
  xmlreader: "xml",
  xmlwriter: "xml",
  zend_opcache: "opcache",
};

// Las extensiones que pide el proyecto y tu PHP no tiene, como aviso; null si no falta ninguna.
export function missingPhpExtensions(required: PhpExtension[], php: PhpInfo): string | null {
  const have = new Set(php.extensions.map(normExt));
  const missing = required.filter((e) => !have.has(normExt(e.name)));
  if (!missing.length) return null;
  const list = missing.map((e) => `${e.name} (la pide ${e.neededBy})`).join(", ");
  const apt = [...new Set(missing.map((e) => `php${php.version}-${APT_PACKAGE[normExt(e.name)] ?? normExt(e.name)}`))].join(" ");
  return (
    `A tu PHP ${php.version} le ${missing.length === 1 ? "falta una extensión" : "faltan extensiones"} que pide el proyecto: ${list}. ` +
    `Sin ${missing.length === 1 ? "ella" : "ellas"}, \`composer install\` falla en el worktree de cada task. ` +
    `En Ubuntu o Debian: \`sudo apt install ${apt}\`.`
  );
}

// La vista del proyecto que reciben las recetas: solo lectura y solo dentro de la carpeta.
export function projectView(root: string): Project {
  const inside = (path: string) => !isAbsolute(path) && !normalize(path).split(/[\\/]/).includes("..");
  const read = (path: string): string | null => {
    if (!inside(path)) return null;
    try {
      return readFileSync(join(root, path), "utf8");
    } catch {
      return null;
    }
  };
  return {
    has: (path) => inside(path) && existsSync(join(root, path)),
    text: (path) => read(path) ?? "",
    json: (path) => {
      const t = read(path);
      if (t === null) return null;
      try {
        const v: unknown = JSON.parse(t);
        return v && typeof v === "object" ? (v as Json) : null;
      } catch {
        return null;
      }
    },
    ignored: (path) => inside(path) && isGitignored(root, path),
  };
}

export function detectProject(root: string, opts: DetectOptions = {}): Detection {
  const has = (f: string) => existsSync(join(root, f));
  const hasTool = opts.hasTool ?? toolOnPath;
  const project = projectView(root);
  const d: Detection = { stacks: [], warnings: [], suggestions: [] };
  const suggested: Recommended[] = [];
  const toolLabels: string[] = []; // Docker y pruebas de navegador: se listan después de los stacks
  const setup: string[] = [];
  const envSteps: string[] = [];
  const tests: string[] = [];
  const needTools = new Set<string>();
  let testsLookedFor = "";
  let testsUnsafe = false;

  const phpExtensions: PhpExtension[] = [];
  const contributions = RECIPES.map((r) => r.detect?.(project)).filter((c): c is Contribution => !!c);

  // ¿Tiene el proyecto un contenedor para su lenguaje? Si sí, lo que lo necesita corre ahí: el mismo
  // PHP y las mismas extensiones que producción, no los de tu máquina.
  let compose: ComposeConfig | null | undefined;
  const getCompose = () => (compose === undefined ? (compose = opts.composeConfig ? opts.composeConfig(root) : readComposeConfig(root)) : compose);
  const wantsContainer = contributions.some((c) => c.containerBins?.length);
  const service = wantsContainer && getCompose() ? phpService(root, getCompose()!) : null;
  if (service) d.docker = { image: service.image, workdir: service.workdir };

  for (const c of contributions) {
    const bins = d.docker ? (c.containerBins ?? []) : [];
    const inContainer = (cmd: string) =>
      bins.some((b) => (b.endsWith("/") ? cmd.startsWith(b) : cmd === b || cmd.startsWith(`${b} `)));
    const wrap = (cmd: string | undefined) => (cmd && inContainer(cmd) ? `${DOCKER_MARK} ${cmd}` : cmd);

    (c.kind === "tool" ? toolLabels : d.stacks).push(c.label);
    setup.push(...(c.setup ?? []).map((s) => wrap(s)!));
    if (c.envSetup?.length) {
      envSteps.push(...c.envSetup.map((s) => wrap(s)!));
      d.env = "example";
    }
    // Lo que corre en el contenedor no necesita estar en tu máquina: Docker sí.
    for (const t of bins.length ? ["docker"] : (c.tools ?? [])) needTools.add(t);
    d.build ??= wrap(c.build);
    d.lint ??= wrap(c.lint);
    d.e2e ??= c.e2e;
    testsLookedFor ||= c.testsLookedFor ?? "";
    d.warnings.push(...(c.warnings ?? []));
    for (const s of c.suggest ?? []) {
      const cmd = s.command && inContainer(s.command) ? `${DOCKER_MARK} ${s.check === "test" ? withMemory(s.command) : s.command}` : s.command;
      suggested.push(recommended(s, cmd));
    }
    // Las extensiones solo importan si PHP corre en tu máquina: la imagen trae las suyas.
    if (!bins.length) phpExtensions.push(...(c.phpExtensions ?? []));

    let test = c.test;
    if (test && c.testCheck === "phpunit") {
      const checked = checkPhpunitTests(root, test, hasTool, getCompose, service, d);
      test = checked.test;
      testsUnsafe ||= checked.unsafe;
    } else {
      test = wrap(test);
    }
    if (test) tests.push(test);
  }
  if (service && d.docker) {
    const hosts = d.dockerService?.hosts ?? [];
    toolLabels.unshift(`PHP en Docker (${service.service}${hosts.length ? ` → ${hosts.join(", ")}` : ""})`);
  }
  if (tests.length) d.test = tests.join(" && ");

  // --- .env fuera de las recetas ---
  // Un .env que git ignora no llega al worktree: se arma desde el ejemplo si hay, si no se copia el tuyo.
  if (!d.env && has(".env") && isGitignored(root, ".env")) {
    if (has(".env.example")) {
      envSteps.push("cp .env.example .env");
      d.env = "example";
    } else {
      envSteps.push('cp "$NEXA_REPO_ROOT/.env" .env');
      d.env = "copy";
    }
  }

  d.stacks.push(...toolLabels);
  const steps = [...setup, ...envSteps]; // el .env al final: key:generate necesita vendor/
  if (steps.length) d.setup = steps.join(" && ");

  // --- Lo que falta para comprobarlo todo ---
  // lint y e2e son un solo comando: cuenta la primera receta que lo recomienda, y solo si nadie lo tiene.
  if (!d.stacks.length) {
    suggested.push(
      recommended(
        {
          check: "test",
          what: "Pruebas",
          task:
            "Agrega pruebas automáticas con la herramienta estándar del lenguaje del proyecto: lo principal, con " +
            "sus casos normales y de error.",
        },
        undefined,
      ),
    );
  }
  const seen = new Set<string>();
  d.suggestions = suggested
    .filter((s) => s.check === "test" || (!d[s.check] && !seen.has(s.check) && seen.add(s.check)))
    .sort((a, b) => CHECK_ORDER.indexOf(a.check) - CHECK_ORDER.indexOf(b.check));
  if (!d.test && testsLookedFor) d.testsLookedFor = testsLookedFor;
  if (testsUnsafe) d.testsUnsafe = true;

  // --- Avisos ---
  if (!d.stacks.length) {
    d.warnings.push(
      "No reconocí el tipo de proyecto: llena los comandos a mano en .nexa.yml. nexa funciona igual, pero sin " +
        "comandos solo opina el revisor.",
    );
  }
  if (d.env === "copy") {
    d.warnings.push(
      "setup copia tu .env al worktree, donde trabaja la IA. Si tiene secretos reales, crea un " +
        ".env.example con valores falsos y vuelve a correr `nexa init --force`.",
    );
  }
  // setup corre composer install en tu máquina (aunque las pruebas corran en Docker).
  if (phpExtensions.length && hasTool("php")) {
    const php = opts.phpInfo ? opts.phpInfo() : readPhpInfo();
    const warning = php && missingPhpExtensions(phpExtensions, php);
    if (warning) d.warnings.push(warning);
  }
  const missing = [...needTools].filter((t) => !hasTool(t));
  if (d.docker && missing.includes("docker")) {
    missing.splice(missing.indexOf("docker"), 1);
    d.warnings.push(
      "No encontré docker en tu máquina: los comandos de PHP corren en la imagen del proyecto ({docker}). " +
        "Instálalo para que setup y las pruebas funcionen.",
    );
  }
  if (missing.length) {
    const docker = has("compose.yaml") || has("docker-compose.yml") || has("Dockerfile");
    const where = d.docker
      ? "Esos comandos corren aquí (en Docker solo corren los de PHP)"
      : `nexa corre los comandos aquí, no dentro de Docker${docker ? " (aunque el proyecto tenga Docker)" : ""}`;
    d.warnings.push(`No encontré ${missing.join(", ")} en tu máquina. ${where}: instálalos para que setup y las pruebas funcionen.`);
  }

  return d;
}

// Pruebas que leen phpunit.xml: ¿son seguras, y dónde tienen que correr?
function checkPhpunitTests(
  root: string,
  test: string,
  hasTool: (name: string) => boolean,
  getCompose: () => ComposeConfig | null,
  service: ReturnType<typeof phpService>,
  d: Detection,
): { test?: string; unsafe: boolean } {
  const envs = testEnvironment(root);
  const compose = getCompose();
  const hosts = compose ? composeHostsUsed(envs.testEnv, compose) : [];
  // Con un servicio de PHP en compose, las pruebas usan su propia copia de los servicios con los que
  // hablan (la base): vacía y en otra red. Ahí tu base de desarrollo no corre peligro.
  const isolated = !!(service && d.docker && hosts.length);
  const shared = sharedDevDatabase(envs);
  if (shared && !(isolated && hosts.includes(envs.testEnv.DB_HOST))) {
    // RefreshDatabase vacía la base que usan las pruebas: con la de desarrollo, se la lleva.
    d.warnings.push(
      `Las pruebas usarían tu base de desarrollo (${shared}) y la borrarían: no propongo \`test\`. ` +
        `Pon en phpunit.xml una base solo para pruebas (por ejemplo DB_DATABASE=${shared}_test, con ` +
        `force="true") o SQLite en memoria, y vuelve a correr \`nexa init --force\`.`,
    );
    return { unsafe: true };
  }

  if (service && d.docker) {
    if (isolated) {
      d.docker.services = hosts;
      const db = envs.testEnv.DB_DATABASE;
      if (hosts.includes(envs.testEnv.DB_HOST) && db && /^\w+$/.test(db)) d.docker.databases = [db];
    }
    d.dockerService = { name: service.service, hosts };
    return { test: `${DOCKER_MARK} ${withMemory(test)}`, unsafe: false };
  }
  if (hosts.length || !hasTool("php")) {
    const why = hosts.length ? `hablan con ${hosts.join(", ")} de Docker Compose` : "no hay php en tu máquina";
    d.warnings.push(
      `Las pruebas tienen que correr en Docker (${why}), pero no encontré el servicio de PHP que monta ` +
        `esta carpeta. Escribe tú el comando en \`test:\` de .nexa.yml.`,
    );
  }
  return { test, unsafe: false };
}

// Las imágenes de PHP oficiales no traen php.ini: PHP usa el límite de 128 MB, que una suite de pruebas
// mediana rebasa (el PHP de tu terminal no tiene límite). PHPUnit y Pest aceptan -d para subirlo.
function withMemory(test: string): string {
  return /^(php artisan test|vendor\/bin\/(phpunit|pest))(\s|$)/.test(test) ? `${test} -d memory_limit=-1` : test;
}
