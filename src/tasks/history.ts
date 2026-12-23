// El historial de nexa: <repo>/.nexa/historial.jsonl. Una línea por intento de `nexa task run` (v: 1) y una
// por cada hecho sin intento (v: 2): una corrida que no empezó o se cortó, una entrega con `task submit` y
// cada spec que se escribió.
//
// Es la bitácora de los tasks: cuántos intentos toma cada task, qué los hace fallar
// y qué tan grande quedó el cambio. Sirve para mejorar nexa con datos, no con impresiones.
//
// Vive en el repo principal (no en el worktree del task) para que sobreviva cuando borras el worktree.
// Solo se escribe en tu máquina: nada sale a internet.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { NEXA_DIR } from "./drafts.js";

export const HISTORY_FILE = "historial.jsonl";

export type AttemptResult =
  | "entregado" // pasó todo y se publicó el PR
  | "falla_check" // task check encontró ✗
  | "no_pasa" // el revisor dijo NO PASA
  | "tiempo" // el coder se quedó sin tiempo
  | "error"; // algo detuvo la corrida (error del agente, spec tocado, fallo al publicar...)

export interface DiffStats {
  archivos: number;
  agregadas: number;
  borradas: number;
  pruebas: number; // archivos de prueba tocados (aproximado, por el nombre del archivo)
}

export interface AttemptEntry {
  v: 1;
  at: string; // cuándo terminó el intento
  corrida: string; // cuándo empezó `task run`: agrupa los intentos de una misma corrida
  nexa: string;
  task: number;
  titulo: string;
  intento: number;
  coder: { agente: string; modelo?: string; esfuerzo?: string };
  resultado: AttemptResult;
  seg: { coder: number; revisor?: number; total: number };
  cambio?: DiffStats; // contra la rama base, sin contar specs/
  checks_fallidos?: string[]; // nombres de las líneas ✗ de task check
  criterios_fallidos?: string[]; // CA que el revisor marcó sin cumplir
  hallazgos_bloquean?: number;
  sugerencias?: number;
  detalle?: string; // para "error": la primera línea del motivo
  pr?: string;
}

// Una corrida que no dejó intento: algo la detuvo antes de empezar, o se cortó a la mitad.
export interface StoppedEvent {
  v: 2;
  tipo: "detenida";
  at: string;
  corrida: string;
  nexa: string;
  task: number;
  motivo: string; // STOP_REASONS, o "interrumpida"
  intento: number; // 0: ni empezó
  detalle?: string;
}

export interface SubmitEvent {
  v: 2;
  tipo: "submit";
  at: string;
  nexa: string;
  task: number;
  pr: string;
}

// Lo que pasó mientras se escribía una spec.
export interface SpecLog {
  resultado: "aprobada" | "rechazada" | "error"; // error: el redactor no pudo trabajar (sin cuota, por ejemplo)
  formato: number; // versiones que rechazó check-spec, o que no se escribieron
  comparada: boolean; // otra IA la comparó con la entrevista
  faltan: number; // acuerdos que alguna versión no traía
  contradicen: number;
  agregados: number; // cosas que nadie acordó
  diferencias: string[];
}

export interface SpecEvent extends SpecLog {
  v: 2;
  tipo: "spec";
  at: string;
  nexa: string;
  nombre: string;
  seg: number;
}

export type HistoryEvent = StoppedEvent | SubmitEvent | SpecEvent;

export const INTERRUPTED = "interrumpida";

export function historyPath(mainRoot: string): string {
  return join(mainRoot, NEXA_DIR, HISTORY_FILE);
}

// Agrega un intento al historial. Si no se puede escribir, avisa pero no detiene la corrida:
// perder una línea de bitácora no justifica tirar el trabajo del coder.
export function recordAttempt(mainRoot: string, entry: AttemptEntry): void {
  append(mainRoot, entry);
}

type Bare<T> = T extends HistoryEvent ? Omit<T, "v" | "at" | "nexa"> : never;

export function recordEvent(mainRoot: string, event: Bare<HistoryEvent>): void {
  append(mainRoot, { v: 2, at: new Date().toISOString(), nexa: nexaVersion(), ...event });
}

function append(mainRoot: string, entry: object): void {
  try {
    mkdirSync(join(mainRoot, NEXA_DIR), { recursive: true });
    appendFileSync(historyPath(mainRoot), JSON.stringify(entry) + "\n");
  } catch (e) {
    console.log(`  ! No pude escribir el historial (${(e as Error).message}); la corrida sigue.`);
  }
}

// Lee el historial. Las líneas que no se entienden se cuentan aparte en vez de tronar.
export function readHistory(mainRoot: string): { entries: AttemptEntry[]; events: HistoryEvent[]; unreadable: number } {
  const path = historyPath(mainRoot);
  if (!existsSync(path)) return { entries: [], events: [], unreadable: 0 };
  const entries: AttemptEntry[] = [];
  const events: HistoryEvent[] = [];
  let unreadable = 0;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as AttemptEntry | HistoryEvent;
      if (e.v === 2 && ["detenida", "submit", "spec"].includes(e.tipo) && typeof e.at === "string") events.push(e);
      else if (e.v === 1 && typeof e.task === "number" && typeof e.corrida === "string") entries.push(e);
      else unreadable++;
    } catch {
      unreadable++;
    }
  }
  return { entries, events, unreadable };
}

// Salida de `git diff --numstat`: "<agregadas>\t<borradas>\t<archivo>" por línea ("-" en binarios).
export function parseNumstat(numstat: string): DiffStats {
  const stats: DiffStats = { archivos: 0, agregadas: 0, borradas: 0, pruebas: 0 };
  for (const line of numstat.split("\n")) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (!m) continue;
    stats.archivos++;
    stats.agregadas += m[1] === "-" ? 0 : Number(m[1]);
    stats.borradas += m[2] === "-" ? 0 : Number(m[2]);
    if (isTestPath(m[3])) stats.pruebas++;
  }
  return stats;
}

// ¿Parece archivo de prueba? Cubre las convenciones comunes de JS/TS, PHP, Python, Go, Dart y Ruby.
// Es una aproximación para el historial; la regla obligatoria de pruebas usará patrones configurables.
export function isTestPath(path: string): boolean {
  const p = path.replace(/\\/g, "/");
  const file = p.split("/").pop() ?? p;
  return (
    /(^|\/)(tests?|__tests__|spec)\//.test(p) ||
    /[._-](test|spec)\.[a-z0-9]+$/i.test(file) ||
    /Test\.php$/.test(file) ||
    /^test_.+\.py$/.test(file) ||
    /_test\.(go|dart|py)$/.test(file)
  );
}

export function nexaVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    return (require("../../package.json") as { version: string }).version;
  } catch {
    return "desconocida";
  }
}

// ---------- Resumen ----------

export interface RunSummary {
  corrida: string;
  task: number;
  titulo: string;
  intentos: number;
  final: AttemptResult; // el resultado del último intento
  seg: number;
  cambio?: DiffStats;
  pr?: string;
}

export interface HistorySummary {
  corridas: RunSummary[]; // de la más reciente a la más vieja
  entregadas: number;
  agotadas: number; // 5 intentos sin pasar
  detenidas: number; // terminaron en "error"
  intentosPorEntrega: number[];
  segPorEntrega: number[];
  fallas: { motivo: string; veces: number }[]; // lo que más hace fallar un intento
  entregasSinPruebas: number; // entregas cuyo cambio no tocó ningún archivo de prueba
}

export function summarize(entries: AttemptEntry[], maxAttempts: number): HistorySummary {
  const byRun = new Map<string, AttemptEntry[]>();
  for (const e of entries) {
    const key = `${e.task}@${e.corrida}`;
    byRun.set(key, [...(byRun.get(key) ?? []), e]);
  }

  const corridas: RunSummary[] = [];
  for (const attempts of byRun.values()) {
    attempts.sort((a, b) => a.intento - b.intento);
    const last = attempts[attempts.length - 1];
    corridas.push({
      corrida: last.corrida,
      task: last.task,
      titulo: last.titulo,
      intentos: last.intento,
      final: last.resultado,
      seg: attempts.reduce((s, a) => s + a.seg.total, 0),
      cambio: last.cambio,
      pr: last.pr,
    });
  }
  corridas.sort((a, b) => (a.corrida < b.corrida ? 1 : a.corrida > b.corrida ? -1 : 0));

  const entregadas = corridas.filter((c) => c.final === "entregado");
  const fallas = new Map<string, number>();
  const add = (motivo: string) => fallas.set(motivo, (fallas.get(motivo) ?? 0) + 1);
  for (const e of entries) {
    if (e.resultado === "falla_check") (e.checks_fallidos?.length ? e.checks_fallidos : ["(sin detalle)"]).forEach((n) => add(`task check: ${n}`));
    if (e.resultado === "no_pasa") {
      if (e.criterios_fallidos?.length) add("revisor: criterio sin cumplir");
      if (e.hallazgos_bloquean) add("revisor: hallazgo que bloquea");
    }
    if (e.resultado === "tiempo") add("se acabó el tiempo del coder");
    if (e.resultado === "error") add(`se detuvo: ${e.detalle ?? "error"}`);
  }

  return {
    corridas,
    entregadas: entregadas.length,
    agotadas: corridas.filter((c) => c.final !== "entregado" && c.final !== "error" && c.intentos >= maxAttempts).length,
    detenidas: corridas.filter((c) => c.final === "error").length,
    intentosPorEntrega: entregadas.map((c) => c.intentos),
    segPorEntrega: entregadas.map((c) => c.seg),
    fallas: [...fallas].map(([motivo, veces]) => ({ motivo, veces })).sort((a, b) => b.veces - a.veces || a.motivo.localeCompare(b.motivo)),
    entregasSinPruebas: entregadas.filter((c) => c.cambio && c.cambio.pruebas === 0).length,
  };
}

// El motivo de un error en una línea. Si la primera termina en ":", la causa viene en la siguiente.
export function firstLine(e: unknown): string {
  const lines = (e instanceof Error ? e.message : String(e)).split("\n").map((l) => l.trim()).filter(Boolean);
  const head = lines[0] ?? "error";
  return (head.endsWith(":") && lines[1] ? `${head} ${lines[1]}` : head).slice(0, 160);
}

export function formatSeconds(s: number): string {
  const r = Math.round(s);
  return r < 60 ? `${r}s` : r < 3600 ? `${Math.floor(r / 60)}m ${r % 60}s` : `${Math.floor(r / 3600)}h ${Math.floor((r % 3600) / 60)}m`;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
