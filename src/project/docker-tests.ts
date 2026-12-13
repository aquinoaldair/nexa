// ¿Dónde corren las pruebas? Si el proyecto las configura para hablar con un servicio de Docker
// Compose (por ejemplo DB_HOST=db en phpunit.xml), solo pueden correr dentro de esa red. Este
// módulo arma, sin adivinar, el `docker run` que las corre ahí, leyendo la configuración final
// que el propio Docker resuelve (`docker compose config`).
//
// El comando monta "$PWD", la carpeta desde donde se corre: en la mesa de un task prueba el código
// de esa mesa, no el de tu carpeta principal.
//
// OJO: `docker compose config` trae los valores ya resueltos, incluidos los que salen de tu .env
// (contraseñas). De ahí solo se leen nombres (imagen, red, carpeta, usuario) y HOME: nunca se
// copia otra variable al comando, porque .nexa.yml se versiona en git.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { tryRun } from "../exec.js";

export interface ComposeService {
  image?: string;
  build?: unknown;
  volumes?: { type?: string; source?: string; target?: string }[];
  working_dir?: string;
  user?: string;
  environment?: Record<string, string | null>;
  networks?: Record<string, unknown>;
}

export interface ComposeConfig {
  name: string;
  services: Record<string, ComposeService>;
  networks?: Record<string, { name?: string } | null>;
}

export const COMPOSE_FILES = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"];

export function hasComposeFile(root: string): boolean {
  return COMPOSE_FILES.some((f) => existsSync(join(root, f)));
}

// La configuración final de Docker Compose, o null si no hay compose o Docker no la puede leer.
export function readComposeConfig(root: string): ComposeConfig | null {
  if (!hasComposeFile(root)) return null;
  const out = tryRun("docker", ["compose", "config", "--format", "json"], { cwd: root });
  if (!out) return null;
  try {
    const c = JSON.parse(out) as ComposeConfig;
    return c && typeof c.name === "string" && c.services ? c : null;
  } catch {
    return null;
  }
}

// --- Las variables que verán las pruebas ---

// Las <env>/<server> de phpunit.xml (o phpunit.xml.dist).
export function phpunitEnv(root: string): Record<string, string> {
  const xml = read(join(root, "phpunit.xml")) || read(join(root, "phpunit.xml.dist"));
  const env: Record<string, string> = {};
  for (const m of xml.matchAll(/<(?:env|server)\s+([^>]*?)\/?>/g)) {
    const name = m[1]!.match(/\bname="([^"]*)"/)?.[1];
    const value = m[1]!.match(/\bvalue="([^"]*)"/)?.[1];
    if (name && value !== undefined) env[name] = value;
  }
  return env;
}

// Un archivo .env simple: CLAVE=valor, sin comentarios ni comillas.
export function dotenv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m) env[m[1]!] = m[2]!.replace(/^(["'])(.*)\1$/, "$2");
  }
  return env;
}

function read(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

// --- ¿Las pruebas son seguras y dónde corren? ---

export interface TestEnvironment {
  devEnv: Record<string, string>; // el .env del que sale la mesa (.env.example, o tu .env)
  testEnv: Record<string, string>; // lo que ven las pruebas: ese .env + lo que fuerza phpunit.xml
}

export function testEnvironment(root: string): TestEnvironment {
  const devEnv = dotenv(read(join(root, ".env.example")) || read(join(root, ".env")));
  return { devEnv, testEnv: { ...devEnv, ...phpunitEnv(root) } };
}

// Si las pruebas usarían la base de desarrollo, devuelve su nombre: correrlas la borraría
// (RefreshDatabase la vacía y la vuelve a crear).
export function sharedDevDatabase({ devEnv, testEnv }: TestEnvironment): string | undefined {
  const conn = testEnv.DB_CONNECTION;
  if (!conn || conn === "sqlite") return undefined;
  const db = testEnv.DB_DATABASE;
  return db && db === devEnv.DB_DATABASE ? db : undefined;
}

// Los servicios de Docker con los que hablan las pruebas: variables *_HOST que son un servicio.
// Con SQLite, DB_HOST no se usa (suele venir de .env.example), así que no cuenta.
export function composeHostsUsed(testEnv: Record<string, string>, compose: ComposeConfig): string[] {
  const services = new Set(Object.keys(compose.services));
  const sqlite = testEnv.DB_CONNECTION === "sqlite";
  const used = Object.entries(testEnv)
    .filter(([k, v]) => /_HOST$/.test(k) && services.has(v) && !(sqlite && k.startsWith("DB_")))
    .map(([, v]) => v);
  return [...new Set(used)];
}

export interface DockerTestPlan {
  service: string; // el servicio cuya imagen corre las pruebas (por ejemplo "app")
  image: string;
  network: string;
  hosts: string[]; // los servicios con los que hablan las pruebas (por ejemplo ["db"])
  command: string;
}

function samePath(a: string | undefined, b: string): boolean {
  if (!a) return false;
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return a === b;
  }
}

// El servicio que corre el código: el que monta la carpeta del proyecto. Si hay varios (como app y
// vite en Laravel), el que construye su propia imagen o usa una de PHP, no una de node.
function pickCodeService(root: string, compose: ComposeConfig, exclude: string[]) {
  const candidates = Object.entries(compose.services)
    .filter(([name]) => !exclude.includes(name))
    .map(([name, s]) => ({ name, s, mount: (s.volumes ?? []).find((v) => v.type === "bind" && samePath(v.source, root)) }))
    .filter((c) => c.mount?.target);
  const score = ({ s }: (typeof candidates)[number]) =>
    (s.build ? 2 : 0) + (/php|laravel|sail/i.test(s.image ?? "") ? 3 : 0) - (/^node/i.test(s.image ?? "") ? 5 : 0);
  return candidates.sort((a, b) => score(b) - score(a))[0];
}

// Arma `docker run … <imagen> <comando de pruebas>` con los datos del servicio que corre el código.
export function dockerTestPlan(root: string, compose: ComposeConfig, testCommand: string, hostsUsed: string[]): DockerTestPlan | null {
  const picked = pickCodeService(root, compose, hostsUsed);
  if (!picked) return null;
  const { name, s, mount } = picked;

  const image = s.image ?? `${compose.name}-${name}`;
  const netKey = Object.keys(s.networks ?? {})[0] ?? "default";
  const network = compose.networks?.[netKey]?.name ?? `${compose.name}_${netKey}`;
  const target = mount!.target!;

  const parts = ["docker run --rm", `--network ${network}`, `-v "$PWD":${target}`, `-w ${s.working_dir ?? target}`];
  // Un usuario numérico es "el de tu máquina" (como "${DOCKER_UID:-1000}:…"): así los archivos que
  // generen las pruebas quedan a tu nombre. Uno con nombre (www-data) se respeta tal cual.
  if (s.user) parts.push(/^\d+(:\d+)?$/.test(s.user) ? `-u "$(id -u):$(id -g)"` : `-u ${s.user}`);
  const home = s.environment?.HOME;
  if (home && /^[\w/.-]+$/.test(home)) parts.push(`-e HOME=${home}`);
  parts.push(image, testCommand);

  return { service: name, image, network, hosts: hostsUsed, command: parts.join(" ") };
}
