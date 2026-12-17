// La base de datos de cada task: una copia propia de los servicios de Docker Compose con los que
// hablan las pruebas (la base, Redis…), vacía y en una red que solo ve ese task.
//
// Como dos cocineros con un horno portátil cada uno, con la misma etiqueta "horno": la receta del
// proyecto dice DB_HOST=db y nadie la cambia, pero en la red del task "db" es SU copia. Así:
//   - dos tasks pueden correr sus pruebas al mismo tiempo sin borrarse las tablas;
//   - tu base de desarrollo es inalcanzable desde las pruebas de un task (está en otra red);
//   - no hay que encender nada antes: la copia sale del compose.yaml del propio proyecto.
//
// Se levanta con `docker compose -p <proyecto>-nexa-<task>` (otro nombre de proyecto = otros
// contenedores, otra red, otros volúmenes), más un archivo que le quita lo que chocaría con tu
// entorno: puertos publicados, nombres fijos y los datos. La copia vive mientras dura el comando de
// nexa (los intentos de `task run` la comparten) y se borra al terminar.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NexaError } from "../errors.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import type { DockerRuntime } from "./docker-run.js";
import { readComposeConfig, type ComposeConfig } from "./docker-tests.js";

// ---------- Lógica pura ----------

// El nombre de proyecto de Compose de la copia: minúsculas, números, - y _.
export function servicesProject(composeName: string, id: string): string {
  return `${composeName}-nexa-${id}`.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
}

// La red del task: la única red de la copia.
export const servicesNetwork = (project: string) => `${project}_nexa`;

export type Engine = "postgres" | "mysql";

// Qué motor de base de datos corre una imagen (para esperar a que esté lista y crear bases).
export function engineOf(image = ""): Engine | null {
  if (/postgres|postgis|timescale/i.test(image)) return "postgres";
  if (/mysql|mariadb|percona/i.test(image)) return "mysql";
  return null;
}

// Dónde guardan sus datos las imágenes de bases de datos. Un bind mount ahí haría que la copia
// abriera los MISMOS archivos que tu base de desarrollo: se quita, y la copia arranca vacía.
const DATA_DIRS = ["/var/lib/postgresql", "/var/lib/mysql", "/var/lib/mariadb", "/data", "/bitnami"];
const isDataDir = (target = "") => DATA_DIRS.some((d) => target === d || target.startsWith(`${d}/`));

const q = (s: string) => JSON.stringify(s); // un texto en YAML, entre comillas

// El archivo que se suma al compose.yaml del proyecto para la copia de cada servicio:
//   - sin puertos publicados ni container_name: chocarían con tu entorno encendido;
//   - sin volúmenes de datos: arranca vacía (los bind mounts de configuración, como scripts de
//     inicio, se quedan);
//   - solo en la red del task, con los mismos nombres con que la encuentran las pruebas.
export function overrideYaml(compose: ComposeConfig, services: string[]): string {
  const lines = ["# Generado por nexa: la copia de los servicios para un task. Se borra con la copia.", "services:"];
  for (const name of services) {
    const s = compose.services[name] ?? {};
    lines.push(`  ${name}:`, "    ports: !reset []", "    container_name: !reset null");
    const binds = (s.volumes ?? []).filter((v) => v.type === "bind" && v.source && v.target && !isDataDir(v.target));
    if (binds.length) {
      lines.push("    volumes: !override");
      for (const v of binds) {
        lines.push(`      - type: bind`, `        source: ${q(v.source!)}`, `        target: ${q(v.target!)}`);
        if (v.read_only) lines.push("        read_only: true");
      }
    } else {
      lines.push("    volumes: !reset []");
    }
    // Con qué nombres la buscan: el del servicio (automático), su container_name y sus alias.
    const aliases = new Set<string>();
    if (s.container_name) aliases.add(s.container_name);
    for (const net of Object.values(s.networks ?? {})) {
      for (const a of (net as { aliases?: string[] } | null)?.aliases ?? []) if (a !== name) aliases.add(a);
    }
    lines.push("    networks: !override", "      nexa:", `        aliases: [${[...aliases].map(q).join(", ")}]`);
  }
  lines.push("networks:", "  nexa: {}", "");
  return lines.join("\n");
}

// Espera a que la base acepte conexiones por TCP. (Por el socket no basta: durante su arranque, las
// imágenes oficiales levantan un servidor temporal que solo escucha por el socket y luego se reinicia.)
export function readyScript(engine: Engine): string {
  const check =
    engine === "postgres"
      ? 'pg_isready -q -h 127.0.0.1 -U "${POSTGRES_USER:-postgres}"'
      : '"$(command -v mariadb-admin || command -v mysqladmin)" ping -h 127.0.0.1 --silent'; // 0 aunque niegue el acceso: basta con que responda
  return `i=0; until ${check} >/dev/null 2>&1; do i=$((i+1)); [ "$i" -ge 90 ] && exit 1; sleep 1; done`;
}

// Crea una base (si no existe) con las credenciales que la propia imagen tiene en su entorno: nexa
// nunca ve contraseñas. El nombre ya viene validado por .nexa.yml (solo letras, números y _).
export function createDatabaseScript(engine: Engine, name: string): string {
  if (engine === "postgres") {
    const user = '"${POSTGRES_USER:-postgres}"';
    return `psql -U ${user} -d postgres -tAc "select 1 from pg_database where datname='${name}'" | grep -q 1 || createdb -U ${user} ${name}`;
  }
  return [
    'cli="$(command -v mariadb || command -v mysql)"',
    'pw="${MYSQL_ROOT_PASSWORD:-$MARIADB_ROOT_PASSWORD}"',
    'user="${MYSQL_USER:-$MARIADB_USER}"',
    `"$cli" -uroot \${pw:+-p"$pw"} -e "CREATE DATABASE IF NOT EXISTS \\\`${name}\\\`;\${user:+ GRANT ALL ON \\\`${name}\\\`.* TO '$user'@'%';}"`,
  ].join("; ");
}

// Los archivos de Compose que usa el proyecto, como los busca `docker compose`: el principal y su
// override, si existe. (Al pasar -f, compose ya no los busca solo.)
export function composeFiles(has: (file: string) => boolean): string[] {
  const base = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"].find(has);
  if (!base) return [];
  const override = ["compose.override.yaml", "compose.override.yml", "docker-compose.override.yaml", "docker-compose.override.yml"].find(has);
  return override ? [base, override] : [base];
}

// ---------- Levantar y borrar la copia ----------

interface Active {
  root: string; // el repo principal: ahí están el compose.yaml y su .env
  project: string;
  files: string[]; // los -f de compose, con el override de nexa al final
  refs: number; // task run la pide, y dentro de él task check la vuelve a pedir: se borra al soltar la última
}
const active = new Map<string, Active>();

function compose(a: Pick<Active, "root" | "project" | "files">, args: string[], timeoutMs = 180_000) {
  const r = spawnSync("docker", ["compose", "-p", a.project, ...a.files.flatMap((f) => ["-f", f]), ...args], {
    cwd: a.root,
    encoding: "utf8",
    timeout: timeoutMs,
  });
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
    throw new NexaError('"docker" no está instalado o no está en el PATH: la base de datos de cada task corre en Docker.');
  }
  return { ok: r.status === 0, output: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

const lastLines = (text: string, n = 4) => text.split("\n").slice(-n).join("\n    ");

// Si nexa termina antes de tiempo (un error, Ctrl+C), la copia no se queda encendida.
function removeAll() {
  for (const a of active.values()) compose(a, ["down", "-v", "--remove-orphans"], 60_000);
  active.clear();
}
// Ctrl+C sin nadie más escuchando: salir (como haría Node) y que "exit" borre las copias. Si hay
// otro (el de los agentes), él sale con process.exit y "exit" también las borra.
const onSigint = () => {
  if (process.listenerCount("SIGINT") === 1) process.exit(130);
};

// Levanta (o reusa) la copia de los servicios del task y devuelve el docker con la red del task.
// Sin `services:` en .nexa.yml no hace nada. id: el número del task, o "init".
export function acquireTaskServices(anyRoot: string, docker: DockerRuntime | undefined, id: string): DockerRuntime | undefined {
  if (!docker?.services?.length) return docker;
  const root = mainRepoRoot(anyRoot);
  const config = readComposeConfig(root);
  if (!config) {
    throw new NexaError(
      `\`docker.services\` de .nexa.yml pide Docker Compose, pero no pude leer su configuración en ${root} ` +
        "(`docker compose config`). Revisa que Docker esté encendido y que el compose.yaml sea válido.",
    );
  }
  const unknown = docker.services.filter((s) => !(s in config.services));
  if (unknown.length) {
    throw new NexaError(
      `\`docker.services\` de .nexa.yml nombra ${unknown.join(", ")}, que no ${unknown.length === 1 ? "es un servicio" : "son servicios"} ` +
        `de tu Docker Compose (tiene: ${Object.keys(config.services).join(", ")}).`,
    );
  }

  const project = servicesProject(config.name, id);
  const network = servicesNetwork(project);
  const withNetwork = { ...docker, network };
  const running = active.get(project);
  if (running) {
    running.refs++;
    return withNetwork;
  }

  const dir = join(root, NEXA_DIR, "services");
  mkdirSync(dir, { recursive: true });
  const overrideFile = join(dir, `${project}.yml`);
  writeFileSync(overrideFile, overrideYaml(config, docker.services));
  const a: Active = { root, project, files: [...composeFiles((f) => existsSync(join(root, f))), overrideFile], refs: 1 };

  const started = Date.now();
  console.error(`  · Base de datos propia del task: copia de ${docker.services.join(", ")} (${project})`);
  if (!active.size) {
    process.on("exit", removeAll);
    process.on("SIGINT", onSigint);
  }
  active.set(project, a);
  try {
    const up = compose(a, ["up", "-d", "--wait", "--no-deps", ...docker.services]);
    if (!up.ok) throw new NexaError(`No pude levantar la copia de ${docker.services.join(", ")}:\n    ${lastLines(up.output)}`);
    for (const name of docker.services) {
      const engine = engineOf(config.services[name].image);
      if (!engine) continue; // Redis y compañía: con --wait basta
      if (!compose(a, ["exec", "-T", name, "sh", "-c", readyScript(engine)], 120_000).ok) {
        throw new NexaError(`La copia de ${name} no aceptó conexiones a tiempo. Revisa sus logs: docker compose -p ${project} logs ${name}`);
      }
      for (const db of docker.databases ?? []) {
        const made = compose(a, ["exec", "-T", name, "sh", "-c", createDatabaseScript(engine, db)]);
        if (!made.ok) throw new NexaError(`No pude crear la base ${db} en la copia de ${name}:\n    ${lastLines(made.output)}`);
      }
    }
  } catch (e) {
    releaseTaskServices(anyRoot, docker, id);
    throw e;
  }
  // Para los scripts del proyecto que lanzan sus propios contenedores (como unas pruebas de
  // navegador): la red donde está la copia. También le llega al coder.
  process.env.NEXA_DOCKER_NETWORK = network;
  console.error(`  ✓ Lista en ${((Date.now() - started) / 1000).toFixed(1)}s, en la red ${network}`);
  return withNetwork;
}

// Suelta la copia; al soltar la última, la borra (contenedores, red y datos).
export function releaseTaskServices(anyRoot: string, docker: DockerRuntime | undefined, id: string): void {
  if (!docker?.services?.length) return;
  const a = [...active.values()].find((x) => x.project.endsWith(`-nexa-${id}`) && x.root === mainRepoRoot(anyRoot));
  if (!a || --a.refs > 0) return;
  compose(a, ["down", "-v", "--remove-orphans"], 60_000);
  rmSync(a.files.at(-1)!, { force: true });
  active.delete(a.project);
  delete process.env.NEXA_DOCKER_NETWORK;
  if (!active.size) {
    process.off("exit", removeAll);
    process.off("SIGINT", onSigint);
  }
}

// Para `task clean`: borra la copia de un task si quedó de una corrida interrumpida (por ejemplo,
// si se apagó la computadora). No falla si no hay nada.
export function removeLeftoverServices(root: string, docker: DockerRuntime | undefined, id: string): void {
  if (!docker?.services?.length) return;
  const config = readComposeConfig(root);
  if (!config) return;
  const project = servicesProject(config.name, id);
  if (active.has(project)) return; // la está usando este mismo proceso
  const dir = join(root, NEXA_DIR, "services");
  mkdirSync(dir, { recursive: true });
  const overrideFile = join(dir, `${project}.yml`);
  writeFileSync(overrideFile, overrideYaml(config, docker.services.filter((s) => s in config.services)));
  const files = [...composeFiles((f) => existsSync(join(root, f))), overrideFile];
  compose({ root, project, files }, ["down", "-v", "--remove-orphans"], 60_000);
  rmSync(overrideFile, { force: true });
}
