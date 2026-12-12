// `nexa task check`: el control de calidad interno, sin IA. Se corre dentro de la mesa de trabajo.
//
//   1. Es un task          rama task/<n>-<nombre>
//   2. Mesa ordenada       nada sin commit
//   3. Hay trabajo         cambios además del plano (specs/)
//   4. Commits             todos con formato Conventional Commits
//   5. Encaja con la obra  se puede unir a origin/<base> sin choques
//   6. Pruebas             build, lint y test de .nexa.yml
//
// Primero lo barato (1-5, milisegundos); si algo falla ahí, no se corren las pruebas (minutos).
// El veredicto se guarda atado al commit exacto que se revisó: si cambias algo, hay que volver a revisar.

import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run } from "../exec.js";
import { NEXA_DIR } from "../tasks/drafts.js";
import { failureSummary, isConventional, parseMergeTreeConflicts, parseTaskBranch } from "../tasks/checks.js";

const COMMAND_TIMEOUT_MS = 15 * 60 * 1000;

interface CheckLine {
  name: string;
  ok: boolean;
  detail: string;
  skipped?: boolean;
}

export interface CheckVerdict {
  ok: boolean;
  task: number | null;
  sha: string;
  checks: CheckLine[];
  at: string;
}

export function runTaskCheck(opts: { json?: boolean }): void {
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. Corre esto dentro de la mesa de trabajo de un task.");

  const verdict = checkTask(root, opts.json ? () => {} : printLine);

  if (opts.json) console.log(JSON.stringify(verdict, null, 2));
  else if (verdict.ok) console.log(`\n✓ VERIFICADO · commit ${verdict.sha.slice(0, 7)}`);
  else console.log(`\n✗ NO PASA · arregla lo marcado con ✗ y vuelve a correr: nexa task check`);

  if (!verdict.ok) process.exitCode = 1;
}

export function printLine(c: CheckLine, pad = "  ") {
  const mark = c.skipped ? "·" : c.ok ? "✓" : "✗";
  console.log(`${pad}${mark} ${c.name.padEnd(22)} ${c.detail}`);
}

// La revisión completa. `report` se llama con cada línea apenas está lista (para ver el avance).
export function checkTask(root: string, report: (c: CheckLine) => void): CheckVerdict {
  const checks: CheckLine[] = [];
  const add = (c: CheckLine) => {
    checks.push(c);
    report(c);
  };
  const git = (...args: string[]) => run("git", args, { cwd: root });
  const sha = git("rev-parse", "HEAD");

  // --- 1. Es un task ---
  const branch = git("branch", "--show-current");
  const task = parseTaskBranch(branch);
  add({
    name: "Es un task",
    ok: !!task,
    detail: task ? `#${task.number} (${branch})` : `la rama "${branch}" no es task/<n>-<nombre>. Entra a la mesa de trabajo del task`,
  });
  if (!task) return finish(root, checks, null, sha);

  const config = loadConfig(root);
  const base = `origin/${config.base_branch}`;

  // --- 2. Mesa ordenada ---
  const dirty = git("status", "--porcelain");
  add({
    name: "Mesa ordenada",
    ok: dirty === "",
    detail: dirty === "" ? "todo está en commits" : `hay cambios sin commit:\n${indent(dirty)}`,
  });

  // Traer la base más reciente: "encajar con la obra" es contra la obra de HOY, no la de ayer.
  git("fetch", "--quiet", "origin", config.base_branch);

  // --- 3. Hay trabajo (además del plano) ---
  const changed = git("diff", "--name-only", `${base}...HEAD`)
    .split("\n")
    .filter((f) => f && !f.startsWith("specs/"));
  add({
    name: "Hay trabajo",
    ok: changed.length > 0,
    detail: changed.length ? `${changed.length} archivo${changed.length === 1 ? "" : "s"} cambiado${changed.length === 1 ? "" : "s"}` : "no hay cambios de código, solo el plano",
  });

  // --- 4. Commits convencionales (sin contar commits de merge, que git escribe solo) ---
  const commits = git("log", "--no-merges", "--format=%h %s", `${base}..HEAD`).split("\n").filter(Boolean);
  const bad = commits.filter((c) => !isConventional(c.slice(c.indexOf(" ") + 1)));
  add({
    name: "Commits convencionales",
    ok: bad.length === 0,
    detail: bad.length ? `no cumplen "tipo: descripción":\n${indent(bad.join("\n"))}` : `${commits.length} commit${commits.length === 1 ? "" : "s"}`,
  });

  // --- 5. Encaja con la obra: prueba la unión en memoria, sin tocar tus archivos ---
  const mt = spawnSync("git", ["merge-tree", "--write-tree", "--name-only", base, "HEAD"], { cwd: root, encoding: "utf8" });
  const conflicts = mt.status === 1 ? parseMergeTreeConflicts(mt.stdout) : [];
  add({
    name: "Encaja con la obra",
    ok: mt.status === 0,
    detail:
      mt.status === 0
        ? `se une a ${base} sin choques`
        : mt.status === 1
          ? `choca con ${base} en:\n${indent(conflicts.join("\n"))}\n      Une ${base} a tu rama (git merge ${base}), resuelve y haz commit`
          : `no pude probar la unión: ${mt.stderr.trim()}`,
  });

  // --- 6. Pruebas: solo si todo lo anterior pasó ---
  const cheapOk = checks.every((c) => c.ok);
  let previousFailed = false;
  for (const name of ["build", "lint", "test"] as const) {
    const cmd = config.commands[name];
    if (!cmd) {
      add({ name, ok: true, skipped: true, detail: "no configurado en .nexa.yml" });
      continue;
    }
    if (!cheapOk || previousFailed) {
      add({ name, ok: false, skipped: true, detail: `no se corrió (${!cheapOk ? "falló una revisión anterior" : "falló un paso anterior"})` });
      continue;
    }
    const r = runProjectCommand(root, name, cmd);
    previousFailed = !r.ok;
    add({ name, ok: r.ok, detail: r.detail });
  }

  return finish(root, checks, task.number, sha);
}

// Los comandos de .nexa.yml SÍ pasan por la terminal (shell): los escribiste tú (texto confiable)
// y pueden necesitar cosas como "npm run build && npm test". Los prompts de IA, nunca.
function runProjectCommand(root: string, name: string, cmd: string): { ok: boolean; detail: string } {
  const started = Date.now();
  const r = spawnSync(cmd, { cwd: root, shell: true, encoding: "utf8", timeout: COMMAND_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;

  // La salida completa queda en un log (dentro de .nexa/, ignorado por git) por si quieres verla toda.
  const logDir = join(root, NEXA_DIR, "check");
  mkdirSync(logDir, { recursive: true });
  const logFile = join(logDir, `${name}.log`);
  writeFileSync(logFile, `$ ${cmd}\n\n${output}`);

  if (r.error && (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT") {
    return { ok: false, detail: `${cmd} · no terminó en ${COMMAND_TIMEOUT_MS / 60000} min (log: ${NEXA_DIR}/check/${name}.log)` };
  }
  if (r.status === 0) return { ok: true, detail: `${cmd} · ${secs}s` };
  return {
    ok: false,
    detail: `${cmd} · falló (código ${r.status}) en ${secs}s\n${indent(failureSummary(output))}\n      Log completo: ${NEXA_DIR}/check/${name}.log`,
  };
}

// Guarda el veredicto atado al commit exacto: .nexa/check/<sha>.json
function finish(root: string, checks: CheckLine[], task: number | null, sha: string): CheckVerdict {
  const verdict: CheckVerdict = { ok: checks.every((c) => c.ok), task, sha, checks, at: new Date().toISOString() };
  const dir = join(root, NEXA_DIR, "check");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${sha}.json`), JSON.stringify(verdict, null, 2));
  return verdict;
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((l) => `        ${l}`)
    .join("\n");
}
