// Las cuentas de `nexa stats`, a partir del historial. Lógica pura: no lee archivos ni usa la red.

import type { PrDates } from "../forge/types.js";
import { INTERRUPTED, median, summarize, type AttemptEntry, type HistoryEvent, type SpecEvent, type StoppedEvent } from "./history.js";

export interface Reason {
  motivo: string;
  veces: number;
}

export interface Stats {
  corridas: {
    total: number;
    entregadas: number;
    alPrimerIntento: number;
    agotadas: number;
    detenidas: number; // un error a medio intento
    interrumpidas: number; // la cortaron a medio intento
    noEmpezaron: number;
    sinFinal: number; // el historial no dice cómo terminó
    segMediana: number | null; // de las entregadas; suma de sus intentos
  };
  noEmpezaron: Reason[];
  fallas: Reason[]; // lo que hizo fallar un intento
  entregasConSubmit: number;
  specs: {
    total: number;
    aprobadas: number;
    aLaPrimera: number; // aprobadas sin ninguna corrección
    formato: number; // specs a las que check-spec les rechazó alguna versión
    comparadas: number;
    conDiferencias: number; // specs que en algún momento no dijeron lo acordado
    faltan: number;
    contradicen: number;
    agregados: number;
  };
  prs: PrStats | null; // null: no se consultó, o no se pudo
}

export interface PrStats {
  total: number;
  unidos: number;
  abiertos: number;
  cerrados: number;
  noEncontrados: number;
  segMediana: number | null; // de abierto a unido
}

const count = (reasons: string[]): Reason[] => {
  const n = new Map<string, number>();
  for (const r of reasons) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n].map(([motivo, veces]) => ({ motivo, veces })).sort((a, b) => b.veces - a.veces || a.motivo.localeCompare(b.motivo));
};

// Lo del periodo. Una corrida cuenta por cuándo empezó, así sus intentos no se parten.
export function since(entries: AttemptEntry[], events: HistoryEvent[], from: string | null) {
  if (!from) return { entries, events };
  return {
    entries: entries.filter((e) => e.corrida >= from),
    events: events.filter((e) => (e.tipo === "detenida" ? e.corrida : e.at) >= from),
  };
}

export function computeStats(entries: AttemptEntry[], events: HistoryEvent[], maxAttempts: number): Stats {
  const h = summarize(entries, maxAttempts);
  const stopped = events.filter((e): e is StoppedEvent => e.tipo === "detenida");
  const idle = stopped.filter((e) => e.intento === 0);
  const cut = stopped.filter((e) => e.intento > 0 && e.motivo === INTERRUPTED);
  const specs = events.filter((e): e is SpecEvent => e.tipo === "spec");
  const total = new Set([...entries, ...stopped].map((e) => `${e.task}@${e.corrida}`)).size;
  const sum = (f: (s: SpecEvent) => number) => specs.reduce((n, s) => n + f(s), 0);
  const differs = (s: SpecEvent) => s.faltan + s.contradicen + s.agregados > 0;
  return {
    corridas: {
      total,
      entregadas: h.entregadas,
      alPrimerIntento: h.intentosPorEntrega.filter((n) => n === 1).length,
      agotadas: h.agotadas,
      detenidas: h.detenidas,
      interrumpidas: cut.length,
      noEmpezaron: idle.length,
      sinFinal: total - h.entregadas - h.agotadas - h.detenidas - cut.length - idle.length,
      segMediana: h.segPorEntrega.length ? median(h.segPorEntrega) : null,
    },
    noEmpezaron: count(idle.map((e) => e.motivo)),
    fallas: h.fallas,
    entregasConSubmit: events.filter((e) => e.tipo === "submit").length,
    specs: {
      total: specs.length,
      aprobadas: specs.filter((s) => s.resultado === "aprobada").length,
      aLaPrimera: specs.filter((s) => s.resultado === "aprobada" && !s.formato && !differs(s)).length,
      formato: specs.filter((s) => s.formato > 0).length,
      comparadas: specs.filter((s) => s.comparada).length,
      conDiferencias: specs.filter(differs).length,
      faltan: sum((s) => s.faltan),
      contradicen: sum((s) => s.contradicen),
      agregados: sum((s) => s.agregados),
    },
    prs: null,
  };
}

// Los números de los PRs entregados, sin repetir: volver a entregar actualiza el mismo.
export function deliveredPrs(entries: AttemptEntry[], events: HistoryEvent[]): number[] {
  const urls = [...entries.map((e) => (e.resultado === "entregado" ? e.pr : undefined)), ...events.map((e) => (e.tipo === "submit" ? e.pr : undefined))];
  const numbers = urls.map((u) => Number(/\/(?:pull|merge_requests)\/(\d+)/.exec(u ?? "")?.[1]));
  return [...new Set(numbers.filter((n) => n > 0))];
}

function secondsToMerge(prs: PrDates[]): number[] {
  return prs.flatMap((p) => (p.state === "MERGED" && p.mergedAt ? [(Date.parse(p.mergedAt) - Date.parse(p.createdAt)) / 1000] : []));
}

export function prStats(asked: number, prs: PrDates[]): PrStats {
  const times = secondsToMerge(prs);
  const of = (state: PrDates["state"]) => prs.filter((p) => p.state === state).length;
  return {
    total: asked,
    unidos: of("MERGED"),
    abiertos: of("OPEN"),
    cerrados: of("CLOSED"),
    noEncontrados: asked - prs.length,
    segMediana: times.length ? Math.round(median(times)) : null,
  };
}
