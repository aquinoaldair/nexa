// `nexa task history`: el resumen de la bitácora de `nexa task run` en este repo.
//
//   ¿Cuántos intentos toma entregar un task? ¿Qué hace fallar más? ¿El coder escribe pruebas?

import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { mainRepoRoot } from "../tasks/project-command.js";
import { formatSeconds, historyPath, median, readHistory, summarize, type RunSummary } from "../tasks/history.js";
import { MAX_ATTEMPTS } from "./task-run.js";

const LAST_RUNS = 10;

export function runTaskHistory(opts: { json?: boolean }): void {
  const here = findRepoRoot();
  if (!here) throw new NexaError("No estás dentro de un repo git.");
  const root = mainRepoRoot(here);
  const { entries, unreadable } = readHistory(root);

  if (opts.json) {
    console.log(JSON.stringify({ archivo: historyPath(root), ilegibles: unreadable, ...summarize(entries, MAX_ATTEMPTS) }, null, 2));
    return;
  }

  console.log(`Historial de nexa task run · ${historyPath(root)}`);
  if (!entries.length) {
    console.log("\n  Todavía no hay corridas. Aparecen aquí después de tu primer nexa task run.");
    if (unreadable) console.log(`  (${unreadable} línea${unreadable === 1 ? "" : "s"} que no se pudo leer)`);
    return;
  }

  const h = summarize(entries, MAX_ATTEMPTS);
  const sinTerminar = h.corridas.length - h.entregadas - h.agotadas - h.detenidas;
  console.log(
    `\n  Corridas: ${h.corridas.length} · entregadas ${h.entregadas} · agotadas ${h.agotadas} · detenidas ${h.detenidas}` +
      (sinTerminar ? ` · sin terminar ${sinTerminar}` : ""),
  );

  if (h.entregadas) {
    const avg = h.intentosPorEntrega.reduce((a, b) => a + b, 0) / h.entregadas;
    console.log(`  Intentos para entregar: promedio ${avg.toFixed(1)} (${h.intentosPorEntrega.join(", ")})`);
    console.log(`  Tiempo para entregar:   mediana ${formatSeconds(median(h.segPorEntrega))}`);
    console.log(`  Entregas sin archivos de prueba: ${h.entregasSinPruebas} de ${h.entregadas}`);
  }

  if (h.fallas.length) {
    console.log("\n  Lo que más hace fallar un intento");
    for (const f of h.fallas.slice(0, 8)) console.log(`    ${String(f.veces).padStart(3)} × ${f.motivo}`);
  }

  console.log(`\n  Últimas corridas`);
  for (const c of h.corridas.slice(0, LAST_RUNS)) console.log(`    ${formatRun(c)}`);
  if (unreadable) console.log(`\n  (${unreadable} línea${unreadable === 1 ? "" : "s"} del historial no se pudo leer)`);
}

function formatRun(c: RunSummary): string {
  const icon = c.final === "entregado" ? "✓" : c.final === "error" ? "■" : "✗";
  const what =
    c.final === "entregado"
      ? `entregado en ${c.intentos} intento${c.intentos === 1 ? "" : "s"}`
      : c.final === "error"
        ? `detenido en el intento ${c.intentos}`
        : c.intentos >= MAX_ATTEMPTS
          ? `agotó los ${MAX_ATTEMPTS} intentos`
          : `sin terminar (intento ${c.intentos})`;
  const size = c.cambio ? ` · +${c.cambio.agregadas} −${c.cambio.borradas} en ${c.cambio.archivos} archivo${c.cambio.archivos === 1 ? "" : "s"}` : "";
  const title = c.titulo.length > 48 ? `${c.titulo.slice(0, 47)}…` : c.titulo;
  return `${icon} #${c.task} ${title} · ${what} · ${formatSeconds(c.seg)}${size}`;
}
