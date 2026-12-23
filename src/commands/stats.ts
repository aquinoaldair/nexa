// `nexa stats`: cómo van tus tasks en todos los proyectos de esta máquina.
//
// Lee el historial de cada proyecto (<repo>/.nexa/historial.jsonl) y, en ese momento, pregunta a GitHub o
// GitLab si los PRs entregados se unieron. No guarda ni manda nada: solo lee.

import { existsSync } from "node:fs";
import { basename } from "node:path";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { openForge } from "../forge/index.js";
import type { PrDates } from "../forge/types.js";
import { firstLine, formatSeconds, historyPath, readHistory, type AttemptEntry, type HistoryEvent } from "../tasks/history.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { knownProjects, rememberProject } from "../tasks/projects.js";
import { computeStats, deliveredPrs, prStats, since, type Reason, type Stats } from "../tasks/stats.js";
import { MAX_ATTEMPTS } from "./task-run.js";

interface Options {
  dias: string;
  repo?: boolean;
  sinRed?: boolean;
  json?: boolean;
}

export function runStats(opts: Options): void {
  const from = periodStart(opts.dias);
  const here = findRepoRoot();
  const current = here ? mainRepoRoot(here) : null;
  if (opts.repo && !current) throw new NexaError("--repo es para el repo donde estás, y no estás dentro de uno.");
  if (current && existsSync(historyPath(current))) rememberProject(current);

  const roots = (opts.repo ? [current!] : knownProjects()).filter((r) => existsSync(historyPath(r)));
  const all = { entries: [] as AttemptEntry[], events: [] as HistoryEvent[], prs: [] as PrDates[], asked: 0 };
  const failed: string[] = [];
  let unreadable = 0;

  const projects = roots.map((root, i) => {
    const history = readHistory(root);
    unreadable += history.unreadable;
    const { entries, events } = since(history.entries, history.events, from);
    const stats = computeStats(entries, events, MAX_ATTEMPTS);
    const numbers = deliveredPrs(entries, events);
    if (!opts.sinRed) {
      try {
        const prs = numbers.length ? openForge(root, loadConfig(root).forge).prDates(numbers) : [];
        stats.prs = prStats(numbers.length, prs);
        all.prs.push(...prs);
        all.asked += numbers.length;
      } catch (e) {
        failed.push(`${basename(root)}: ${firstLine(e)}`);
      }
    }
    // Dos tasks de proyectos distintos pueden tener el mismo número: aquí se separan.
    all.entries.push(...entries.map((e) => ({ ...e, corrida: `${e.corrida}#${i}` })));
    all.events.push(...events.map((e) => (e.tipo === "detenida" ? { ...e, corrida: `${e.corrida}#${i}` } : e)));
    return { nombre: basename(root), ...stats };
  });

  const total = computeStats(all.entries, all.events, MAX_ATTEMPTS);
  if (!opts.sinRed && failed.length < Math.max(roots.length, 1)) total.prs = prStats(all.asked, all.prs);

  if (opts.json) {
    failed.forEach((f) => console.error(`No pude consultar los PRs de ${f}`));
    console.log(JSON.stringify({ v: 1, desde: from, hasta: new Date().toISOString(), ilegibles: unreadable, prsSinConsultar: failed.length, total, proyectos: projects }, null, 2));
    return;
  }

  console.log(`Estadísticas de nexa · ${from ? `últimos ${plural(Number(opts.dias), "día")}` : "todo el historial"}`);
  if (!roots.length) {
    console.log("\n  Todavía no conozco proyectos con historial. Entra a uno donde ya usaste nexa y repite el comando:");
    console.log("  desde ahí lo recuerda. Los que uses de ahora en adelante aparecen solos.");
    return;
  }

  const width = Math.max(...projects.map((p) => p.nombre.length));
  console.log("\n  Proyectos");
  for (const p of projects) console.log(`    ${p.nombre.padEnd(width)}  ${projectLine(p)}`);
  printTotal(total);

  const differences = all.events.flatMap((e) => (e.tipo === "spec" ? e.diferencias.map((d) => ({ at: e.at, text: `${e.nombre}: ${d}` })) : []));
  if (differences.length) {
    console.log("\n  Últimas diferencias entre la spec y la entrevista");
    differences.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 5).forEach((d) => console.log(`    - ${d.text}`));
  }
  if (failed.length) {
    console.log("\n  ⚠ No pude consultar los PRs de:");
    failed.forEach((f) => console.log(`    ${f}`));
  }
  if (unreadable) console.log(`\n  (${plural(unreadable, "línea")} del historial no se pudo leer)`);
}

function periodStart(dias: string): string | null {
  if (dias === "todo") return null;
  const n = Number(dias);
  if (!Number.isInteger(n) || n < 1 || n > 36_500) throw new NexaError(`--dias "${dias}": escribe un número de días (por ejemplo 7) o "todo".`);
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

function projectLine(s: Stats): string {
  const c = s.corridas;
  if (!c.total && !s.specs.total && !s.entregasConSubmit) return "sin actividad en este periodo";
  return [
    `${c.entregadas} de ${plural(c.total, "corrida")} ${c.entregadas === 1 ? "entregada" : "entregadas"}`,
    c.segMediana === null ? "" : `mediana ${formatSeconds(c.segMediana)}`,
    s.prs?.total ? `${s.prs.unidos} de ${s.prs.total} PR unidos` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function printTotal(s: Stats): void {
  const c = s.corridas;
  const list = (title: string, reasons: Reason[]) => {
    if (!reasons.length) return;
    console.log(`\n  ${title}`);
    reasons.slice(0, 8).forEach((r) => console.log(`    ${String(r.veces).padStart(3)} × ${r.motivo}`));
  };

  console.log("\n  Corridas de task run");
  console.log(`    Entregadas:           ${c.entregadas} de ${c.total}`);
  if (c.entregadas) {
    console.log(`    Al primer intento:    ${c.alPrimerIntento} de ${c.entregadas}`);
    console.log(`    Tiempo para entregar: mediana ${formatSeconds(c.segMediana!)}`);
  }
  const rest = [
    [c.agotadas, "agotó los intentos"],
    [c.detenidas, "se detuvo por un error"],
    [c.interrumpidas, "se cortó a la mitad"],
    [c.noEmpezaron, "no empezó"],
    [c.sinFinal, "sin final conocido"],
  ] as const;
  const others = rest.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
  if (others.length) console.log(`    Las demás:            ${others.join(" · ")}`);
  if (s.entregasConSubmit) console.log(`    Con task submit:      ${plural(s.entregasConSubmit, "entrega")} más`);

  list("Por qué no empezaron", s.noEmpezaron);
  list("Lo que más hace fallar un intento", s.fallas);

  const p = s.specs;
  console.log("\n  Specs");
  if (!p.total) console.log("    Sin datos en este periodo (se registran desde la versión que trajo nexa stats)");
  else {
    console.log(`    Aprobadas:            ${p.aprobadas} de ${p.total} · ${p.aLaPrimera} sin correcciones`);
    if (p.formato) console.log(`    Rechazó check-spec:   ${p.formato}`);
    console.log(
      `    Con diferencias:      ${p.conDiferencias} de ${p.comparadas} comparadas con la entrevista` +
        (p.conDiferencias ? ` (faltaba ${p.faltan} · contradecía ${p.contradicen} · nadie lo acordó ${p.agregados})` : ""),
    );
  }

  if (s.prs?.total) {
    const r = s.prs;
    const state = [
      [r.abiertos, "sin unir todavía"],
      [r.cerrados, "cerrado sin unir"],
      [r.noEncontrados, "no encontrado"],
    ] as const;
    console.log("\n  PRs entregados");
    console.log(`    Unidos:               ${r.unidos} de ${r.total}${state.filter(([n]) => n > 0).map(([n, w]) => ` · ${n} ${w}`).join("")}`);
    if (r.segMediana !== null) console.log(`    De abierto a unido:   mediana ${formatSeconds(r.segMediana)}`);
  }
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
