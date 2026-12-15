// Recetas por stack: mirar un proyecto y proponer sus comandos para .nexa.yml, sin preguntarte nada.
//
// La idea es "conectar y listo": nexa reconoce el stack (como una computadora reconoce una
// impresora) y escribe la configuración que ese stack necesita. Solo propone lo que de verdad
// existe en el proyecto (no `php artisan test` si no hay PHPUnit) y te avisa de lo que falta.
//
// Un proyecto puede tener varias partes (Laravel trae composer.json Y package.json): cada receta
// aporta lo suyo y se combinan.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import {
  composeHostsUsed,
  dockerTestPlan,
  readComposeConfig,
  sharedDevDatabase,
  testEnvironment,
  type ComposeConfig,
  type DockerTestPlan,
} from "./docker-tests.js";

export interface Detection {
  stacks: string[]; // lo que se reconoció, para decírtelo: ["Laravel 12", "Vite (npm)"]
  setup?: string;
  build?: string;
  lint?: string;
  test?: string;
  e2e?: string; // pruebas de navegador (Playwright o Cypress)
  // De dónde sale el .env de la mesa: "example" = se arma desde .env.example (tu .env real no
  // llega), "copy" = se copia tu .env (no hay ejemplo del que partir).
  env?: "example" | "copy";
  // Si las pruebas corren dentro de Docker: con qué imagen y en qué red (para comprobarlas).
  testDocker?: DockerTestPlan;
  warnings: string[]; // lo que falta o conviene revisar, en palabras simples
}

export interface DetectOptions {
  // ¿Está instalada esta herramienta en tu máquina? (para las pruebas se reemplaza)
  hasTool?: (name: string) => boolean;
  // La configuración final de Docker Compose (para las pruebas se reemplaza)
  composeConfig?: (root: string) => ComposeConfig | null;
}

type Json = Record<string, unknown>;

function readJson(file: string): Json | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Json;
  } catch {
    return null;
  }
}

function readText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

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

// La versión mayor de un paquete de composer: primero la instalada (composer.lock), si no la pedida.
function composerMajor(root: string, name: string, constraint: unknown): string | undefined {
  const lock = readJson(join(root, "composer.lock"));
  const pkgs = [...((lock?.packages as Json[]) ?? []), ...((lock?.["packages-dev"] as Json[]) ?? [])];
  const locked = pkgs.find((p) => p.name === name)?.version;
  const from = typeof locked === "string" ? locked : typeof constraint === "string" ? constraint : "";
  return from.match(/(\d+)/)?.[1];
}

// Los nombres de script que suelen correr las pruebas de navegador, en orden de preferencia.
const E2E_SCRIPTS = ["e2e", "test:e2e", "e2e:test", "test:browser"];

// npm crea este script de relleno con `npm init`: no es una prueba.
const NPM_PLACEHOLDER_TEST = /no test specified/;

export function detectProject(root: string, opts: DetectOptions = {}): Detection {
  const has = (f: string) => existsSync(join(root, f));
  const hasTool = opts.hasTool ?? toolOnPath;
  const d: Detection = { stacks: [], warnings: [] };
  const setup: string[] = [];
  const envSteps: string[] = [];
  const needTools = new Set<string>();
  let testsLookedFor = "";
  let testsUnsafe = false;
  let dockerLabel = ""; // va al final de "detectado", después de todos los stacks
  let e2eLabel = "";

  // --- PHP / Laravel ---
  const composer = readJson(join(root, "composer.json"));
  if (composer) {
    const req = obj(composer.require);
    const dev = obj(composer["require-dev"]);
    const all = { ...req, ...dev };
    const scripts = obj(composer.scripts);
    const isLaravel = has("artisan") && "laravel/framework" in req;
    const major = isLaravel ? composerMajor(root, "laravel/framework", req["laravel/framework"]) : undefined;
    d.stacks.push(isLaravel ? `Laravel${major ? ` ${major}` : ""}` : "PHP (composer)");
    setup.push("composer install");
    needTools.add("php").add("composer");

    // Pruebas: solo si el proyecto trae con qué correrlas.
    // `php artisan test` necesita nunomaduro/collision además de PHPUnit o Pest.
    const hasPest = "pestphp/pest" in all;
    const hasPhpunit = "phpunit/phpunit" in all;
    if (isLaravel && (hasPest || hasPhpunit) && "nunomaduro/collision" in all) d.test = "php artisan test";
    else if (scripts.test) d.test = "composer test";
    else if (hasPest) d.test = "vendor/bin/pest";
    else if (hasPhpunit) d.test = "vendor/bin/phpunit";
    testsLookedFor = "PHPUnit ni Pest";

    // Estilo: el script del proyecto, o Pint si está instalado.
    if (scripts.lint) d.lint = "composer lint";
    else if ("laravel/pint" in all) d.lint = "vendor/bin/pint --test";

    // .env: en Laravel la mesa arma el suyo desde .env.example, con su propia llave.
    if (isLaravel && has(".env.example")) {
      envSteps.push("cp .env.example .env", "php artisan key:generate");
      d.env = "example";
    }

    // ¿Son seguras las pruebas, y dónde tienen que correr?
    if (d.test) {
      const envs = testEnvironment(root);
      const shared = sharedDevDatabase(envs);
      if (shared) {
        // RefreshDatabase vacía la base que usan las pruebas: con la de desarrollo, se la lleva.
        d.warnings.push(
          `Las pruebas usarían tu base de desarrollo (${shared}) y la borrarían: no propongo \`test\`. ` +
            `Pon en phpunit.xml una base solo para pruebas (por ejemplo DB_DATABASE=${shared}_test, con ` +
            `force="true") o SQLite en memoria, y vuelve a correr \`nexa init --force\`.`,
        );
        d.test = undefined;
        testsUnsafe = true;
      } else {
        const compose = opts.composeConfig ? opts.composeConfig(root) : readComposeConfig(root);
        const hosts = compose ? composeHostsUsed(envs.testEnv, compose) : [];
        if (hosts.length || !hasTool("php")) {
          const why = hosts.length ? `hablan con ${hosts.join(", ")} de Docker Compose` : "no hay php en tu máquina";
          const plan = compose ? dockerTestPlan(root, compose, d.test, hosts) : null;
          if (plan) {
            d.test = plan.command;
            d.testDocker = plan;
            dockerLabel = `pruebas en Docker (${plan.service} → ${hosts.join(", ") || "sin servicios"})`;
          } else {
            d.warnings.push(
              `Las pruebas tienen que correr en Docker (${why}), pero no encontré el servicio que monta ` +
                `esta carpeta. Escribe tú el comando en \`test:\` de .nexa.yml.`,
            );
          }
        }
      }
    }
  }

  // --- JavaScript / TypeScript ---
  const pkg = readJson(join(root, "package.json"));
  if (pkg) {
    // El lockfile delata qué gestor de paquetes usa el proyecto.
    const pm = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
    const deps = { ...obj(pkg.dependencies), ...obj(pkg.devDependencies) };
    const frameworks = [
      ["next", "Next.js"],
      ["nuxt", "Nuxt"],
      ["react", "React"],
      ["vue", "Vue"],
      ["svelte", "Svelte"],
      ["vite", "Vite"],
    ]
      .filter(([dep]) => dep! in deps)
      .map(([, label]) => label!);
    d.stacks.push(`${frameworks.length ? frameworks.join(" + ") : "Node"} (${pm})`);
    setup.push(
      pm === "pnpm"
        ? "pnpm install --frozen-lockfile"
        : pm === "yarn"
          ? "yarn install --frozen-lockfile"
          : has("package-lock.json")
            ? "npm ci"
            : "npm install",
    );
    needTools.add("node").add(pm);

    const scripts = obj(pkg.scripts) as Record<string, string>;
    const run = (s: string) => (pm === "npm" && s === "test" ? "npm test" : `${pm} run ${s}`);
    if (scripts.build) d.build = run("build");
    if (scripts.lint && !d.lint) d.lint = run("lint");
    // Las pruebas del front (Vitest, Jest…) se suman a las del servidor, no las reemplazan:
    // en un Laravel + Vue, cada una prueba una parte distinta de la app.
    if (scripts.test && !NPM_PLACEHOLDER_TEST.test(scripts.test)) {
      const front = run("test");
      d.test = d.test ? `${d.test} && ${front}` : front;
    }
    if (!testsLookedFor) testsLookedFor = "un script test en package.json";

    // Pruebas de navegador: el script del proyecto si tiene uno (suele levantar la app antes),
    // si no, el comando de la herramienta, que necesita que la app arranque sola.
    const e2eTool = "@playwright/test" in deps ? "Playwright" : "cypress" in deps ? "Cypress" : null;
    if (e2eTool) {
      const script = E2E_SCRIPTS.find((s) => scripts[s]);
      d.e2e = script ? run(script) : e2eTool === "Playwright" ? "npx playwright test" : "npx cypress run";
      e2eLabel = `pruebas de navegador (${e2eTool})`;
      if (!script) {
        d.warnings.push(
          `Encontré ${e2eTool} sin un script e2e en package.json: propongo \`${d.e2e}\`. Revisa que levante la app ` +
            `sola (en Playwright, con webServer en playwright.config), o escribe tu comando en \`e2e:\` de .nexa.yml.`,
        );
      }
    }
  }

  // --- Flutter / Dart ---
  if (has("pubspec.yaml")) {
    const isFlutter = /^\s*flutter:/m.test(readText(join(root, "pubspec.yaml")));
    const tool = isFlutter ? "flutter" : "dart";
    d.stacks.push(isFlutter ? "Flutter" : "Dart");
    setup.push(`${tool} pub get`);
    needTools.add(tool);
    d.lint ??= `${tool} analyze`;
    // `flutter test` sin carpeta test/ falla: solo se propone si hay pruebas.
    if (has("test")) d.test ??= `${tool} test`;
    if (!testsLookedFor) testsLookedFor = "una carpeta test/";
  }

  // --- .env fuera de Laravel ---
  // Un .env que git ignora no llega a la mesa: se arma desde el ejemplo si hay, si no se copia el tuyo.
  if (!d.env && has(".env") && isGitignored(root, ".env")) {
    if (has(".env.example")) {
      envSteps.push("cp .env.example .env");
      d.env = "example";
    } else {
      envSteps.push('cp "$NEXA_REPO_ROOT/.env" .env');
      d.env = "copy";
    }
  }

  if (dockerLabel) d.stacks.push(dockerLabel);
  if (e2eLabel) d.stacks.push(e2eLabel);

  const steps = [...setup, ...envSteps]; // el .env al final: key:generate necesita vendor/
  if (steps.length) d.setup = steps.join(" && ");

  // --- Avisos ---
  if (!d.stacks.length) {
    d.warnings.push("No reconocí el tipo de proyecto: llena los comandos a mano en .nexa.yml.");
  } else if (!d.test && !testsUnsafe) {
    d.warnings.push(
      `No encontré pruebas (busqué ${testsLookedFor}). Sin \`test\`, nexa no puede comprobar que el ` +
        `código funciona, solo que el revisor está de acuerdo. Te recomiendo que tu primer task sea ` +
        `agregarlas, y que en ese mismo task se ponga \`test:\` en .nexa.yml: la revisión lee el .nexa.yml ` +
        `del task, así que las pruebas nuevas se corren desde ese primer PR.`,
    );
  }
  if (d.env === "copy") {
    d.warnings.push(
      "setup copia tu .env a la mesa, donde trabaja la IA. Si tiene secretos reales, crea un " +
        ".env.example con valores falsos y vuelve a correr `nexa init --force`.",
    );
  }
  const missing = [...needTools].filter((t) => !hasTool(t));
  if (missing.length) {
    const docker = has("compose.yaml") || has("docker-compose.yml") || has("Dockerfile");
    d.warnings.push(
      `No encontré ${missing.join(", ")} en tu máquina. nexa corre los comandos aquí, no dentro de Docker` +
        `${docker ? " (aunque el proyecto tenga Docker)" : ""}: instálalos para que setup y las pruebas funcionen.`,
    );
  }

  return d;
}
