// `npm run release`: publica una versión nueva de nexa. Se corre desde la copia de desarrollo.
//
//   1. Revisa       rama main, nada sin commit, al día con GitHub, pruebas en verde
//   2. Calcula      versión nueva a partir de los commits desde la última etiqueta
//   3. Muestra      versión y CHANGELOG, y pregunta antes de tocar nada
//   4. Crea         package.json + CHANGELOG.md, commit "chore(release): vX.Y.Z" y etiqueta vX.Y.Z
//   5. Sube         solo si confirmas: push de main y de la etiqueta juntos (sin --force)
//
// Opciones:
//   --dry-run              solo muestra qué haría
//   --as patch|minor|major fuerza el tipo de versión (p. ej. cuando solo hay docs)
//   --yes                  no pregunta (para scripts)

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { NexaError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { failureSummary } from "../tasks/checks.js";
import {
  bumpFor,
  changelogSection,
  isReleaseCommit,
  isSemver,
  nextVersion,
  parseCommit,
  prependChangelog,
  type Bump,
  type Commit,
} from "./version.js";

const BASE = "main";

interface Options {
  dryRun: boolean;
  as: Bump | null;
  yes: boolean;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { dryRun: false, as: null, yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--yes") opts.yes = true;
    else if (a === "--as") {
      const v = argv[++i];
      if (v !== "patch" && v !== "minor" && v !== "major") throw new NexaError("--as debe ser patch, minor o major");
      opts.as = v;
    } else throw new NexaError(`Opción desconocida: ${a}`);
  }
  return opts;
}

// La raíz de nexa: este archivo vive en dist/release/main.js.
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const git = (...args: string[]) => run("git", args, { cwd: root });

async function ask(question: string, opts: Options): Promise<boolean> {
  if (opts.yes) return true;
  if (!process.stdin.isTTY) throw new NexaError("Necesito confirmación y no hay terminal. Usa --yes si es a propósito.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [s/N] `);
  rl.close();
  return /^s(i|í)?$/i.test(answer.trim());
}

function ok(msg: string) {
  console.log(`  ✓ ${msg}`);
}

// --- 1. Revisiones: si algo falla aquí, no se toca nada ---
function preflight(): void {
  const branch = git("branch", "--show-current");
  if (branch !== BASE) throw new NexaError(`Estás en la rama "${branch}". Las versiones se publican desde ${BASE}.`);
  ok(`rama ${BASE}`);

  const dirty = git("status", "--porcelain");
  if (dirty) throw new NexaError(`Hay cambios sin commit:\n${dirty}`);
  ok("todo está en commits");

  git("fetch", "--quiet", "--tags", "origin", BASE);
  const head = git("rev-parse", "HEAD");
  const remote = git("rev-parse", `origin/${BASE}`);
  if (head !== remote) {
    const ahead = git("rev-list", "--count", `origin/${BASE}..HEAD`);
    const behind = git("rev-list", "--count", `HEAD..origin/${BASE}`);
    throw new NexaError(
      `Tu ${BASE} no es igual al de GitHub (${ahead} commit(s) sin subir, ${behind} sin bajar). ` +
        `Sincroniza primero (git pull / git push) para que la versión sea la misma en los dos lados.`,
    );
  }
  ok("al día con GitHub");

  const t = spawnSync("npm", ["test"], { cwd: root, encoding: "utf8" });
  if (t.status !== 0) throw new NexaError(`Las pruebas fallan:\n${failureSummary(`${t.stdout}${t.stderr}`)}`);
  ok("pruebas en verde");
}

function commitsSince(tag: string | null): Commit[] {
  const range = tag ? `${tag}..HEAD` : "HEAD";
  // %x1f separa campos y %x1e separa commits: el cuerpo puede tener saltos de línea.
  const out = git("log", "--no-merges", "--format=%H%x1f%s%x1f%b%x1e", range);
  return out
    .split("\x1e")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [hash, subject, body] = r.split("\x1f");
      return parseCommit(hash, subject, body ?? "");
    })
    .filter((c) => !isReleaseCommit(c));
}

function today(): string {
  return new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD en hora local
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const pkgPath = join(root, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version: string };
  if (!isSemver(pkg.version)) throw new NexaError(`package.json tiene la versión "${pkg.version}", que no es MAYOR.MENOR.PARCHE`);

  console.log("Revisando\n");
  preflight();

  // --- 2. Calcular la versión ---
  const lastTag = tryRun("git", ["describe", "--tags", "--abbrev=0", "--match", "v*"], { cwd: root });
  const commits = commitsSince(lastTag);
  let version: string;
  if (!lastTag) {
    // Primera versión: se publica la que ya dice package.json.
    version = pkg.version;
  } else {
    if (lastTag !== `v${pkg.version}`) {
      throw new NexaError(`La última etiqueta es ${lastTag} pero package.json dice ${pkg.version}. Deben coincidir.`);
    }
    if (!commits.length) throw new NexaError(`No hay commits nuevos desde ${lastTag}: nada que publicar.`);
    const bump = opts.as ?? bumpFor(commits);
    if (!bump) {
      throw new NexaError(
        `Desde ${lastTag} solo hay cambios internos (docs, test, chore...): no hace falta versión nueva.\n` +
          `  Si igual quieres publicar: npm run release -- --as patch`,
      );
    }
    version = nextVersion(pkg.version, bump);
  }
  const tag = `v${version}`;
  if (tryRun("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], { cwd: root })) {
    throw new NexaError(`La etiqueta ${tag} ya existe.`);
  }

  // --- 3. Mostrar ---
  const section = changelogSection(version, today(), commits);
  const from = lastTag ? `${lastTag} → ${tag}` : `${tag} (primera versión)`;
  console.log(`\nVersión: ${from} · ${commits.length} commit${commits.length === 1 ? "" : "s"}\n`);
  console.log(section.replace(/^/gm, "  "));

  if (opts.dryRun) {
    console.log("(--dry-run: no se cambió nada)");
    return;
  }
  if (!(await ask(`¿Crear la versión ${tag}?`, opts))) {
    console.log("Cancelado: no se cambió nada.");
    return;
  }

  // --- 4. Crear (local) ---
  if (version !== pkg.version) {
    // Actualiza package.json y package-lock.json juntos.
    run("npm", ["version", version, "--no-git-tag-version"], { cwd: root });
  }
  const changelogPath = join(root, "CHANGELOG.md");
  const existing = existsSync(changelogPath) ? readFileSync(changelogPath, "utf8") : null;
  writeFileSync(changelogPath, prependChangelog(existing, section));

  git("add", "package.json", "package-lock.json", "CHANGELOG.md");
  git("commit", "--quiet", "-m", `chore(release): ${tag}`);
  // verbatim: sin esto git borra las líneas que empiezan con "#" (los títulos del CHANGELOG).
  git("tag", "-a", "--cleanup=verbatim", tag, "-m", `nexa ${tag}\n\n${section}`);
  console.log("");
  ok(`commit chore(release): ${tag}`);
  ok(`etiqueta ${tag}`);

  // --- 5. Subir ---
  const pushCmd = `git push --atomic origin ${BASE} ${tag}`;
  if (!(await ask(`\n¿Subir ${tag} a GitHub?`, opts))) {
    console.log(`\nQuedó solo en tu máquina. Para subirla después:\n  ${pushCmd}`);
    console.log(`Para deshacerla:\n  git tag -d ${tag} && git reset --hard HEAD~1`);
    return;
  }
  // --atomic: se suben los dos o ninguno, así nunca queda una etiqueta sin su commit.
  git("push", "--quiet", "--atomic", "origin", BASE, tag);
  ok(`${tag} publicada en GitHub`);
}

main().catch((e) => {
  if (e instanceof NexaError) {
    console.error(`\n✗ ${e.message}`);
    process.exitCode = 1;
  } else throw e;
});
