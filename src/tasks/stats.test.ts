import { describe, expect, it } from "vitest";
import type { AttemptEntry, HistoryEvent, SpecEvent, StoppedEvent } from "./history.js";
import { computeStats, deliveredPrs, prStats, since } from "./stats.js";

const attempt = (over: Partial<AttemptEntry>): AttemptEntry => ({
  v: 1, at: "2026-12-10T10:10:00.000Z", corrida: "2026-12-10T10:00:00.000Z", nexa: "0.30.0", task: 1, titulo: "Uno", intento: 1,
  coder: { agente: "claude" }, resultado: "entregado", seg: { coder: 60, total: 100 }, ...over,
});
const stopped = (over: Partial<StoppedEvent>): StoppedEvent => ({
  v: 2, tipo: "detenida", at: "2026-12-10T10:00:01.000Z", corrida: "2026-12-10T10:00:00.000Z", nexa: "0.30.0", task: 1, motivo: "setup falló", intento: 0, ...over,
});
const spec = (over: Partial<SpecEvent>): SpecEvent => ({
  v: 2, tipo: "spec", at: "2026-12-10T09:00:00.000Z", nexa: "0.30.0", nombre: "uno", seg: 90, resultado: "aprobada", formato: 0,
  comparada: true, faltan: 0, contradicen: 0, agregados: 0, diferencias: [], ...over,
});

describe("computeStats", () => {
  it("cada corrida cuenta una vez y cae en un solo final", () => {
    const s = computeStats(
      [
        attempt({}),
        attempt({ task: 2, resultado: "falla_check", checks_fallidos: ["test"], seg: { coder: 1, total: 200 } }),
        attempt({ task: 2, intento: 2, seg: { coder: 1, total: 100 } }),
        attempt({ task: 3, resultado: "error", detalle: "sin cuota" }),
        attempt({ task: 4, resultado: "no_pasa", criterios_fallidos: ["CA-1"] }), // y la cortaron en el intento 2
        attempt({ task: 5, resultado: "tiempo" }), // una vieja, sin final
      ],
      [
        stopped({ task: 4, motivo: "interrumpida", intento: 2 }),
        stopped({ task: 6 }),
        stopped({ task: 6, corrida: "2026-12-10T11:00:00.000Z" }),
        stopped({ task: 7, motivo: "interrumpida", intento: 0 }),
      ],
      5,
    );
    expect(s.corridas).toEqual({
      total: 8, entregadas: 2, alPrimerIntento: 1, agotadas: 0, detenidas: 1, interrumpidas: 1, noEmpezaron: 3, sinFinal: 1, segMediana: 200,
    });
    expect(s.noEmpezaron).toEqual([{ motivo: "setup falló", veces: 2 }, { motivo: "interrumpida", veces: 1 }]);
  });

  it("las specs: cuántas salieron bien a la primera y qué encontró la comparación", () => {
    const s = computeStats([], [spec({}), spec({ formato: 1 }), spec({ faltan: 2, agregados: 1 }), spec({ resultado: "error", comparada: false })], 5).specs;
    expect(s).toEqual({ total: 4, aprobadas: 3, aLaPrimera: 1, formato: 1, comparadas: 3, conDiferencias: 1, faltan: 2, contradicen: 0, agregados: 1 });
  });

  it("sin datos, los tiempos son null y no cero", () => {
    expect(computeStats([], [], 5).corridas).toMatchObject({ total: 0, segMediana: null });
    expect(prStats(0, []).segMediana).toBeNull();
  });
});

describe("since", () => {
  it("una corrida entra o sale completa, por cuándo empezó", () => {
    const events: HistoryEvent[] = [stopped({}), spec({ at: "2026-12-12T00:00:00.000Z" })];
    const r = since([attempt({ at: "2026-12-11T00:05:00.000Z", corrida: "2026-12-10T23:50:00.000Z" })], events, "2026-12-11T00:00:00.000Z");
    expect(r.entries).toEqual([]);
    expect(r.events).toEqual([events[1]]);
  });
});

describe("PRs", () => {
  it("el mismo PR entregado dos veces cuenta una; sirve en GitHub y GitLab", () => {
    const pr = "https://github.com/a/b/pull/8";
    const submit: HistoryEvent = { v: 2, tipo: "submit", at: "2026-12-10T10:00:00.000Z", nexa: "0.30.0", task: 3, pr: "https://vcs.x.mx/a/b/-/merge_requests/5" };
    expect(deliveredPrs([attempt({ pr }), attempt({ pr }), attempt({ resultado: "error" })], [submit])).toEqual([8, 5]);
  });

  it("el tiempo es de abierto a unido, solo de los unidos", () => {
    const createdAt = "2026-12-10T10:00:00.000Z";
    expect(
      prStats(4, [
        { number: 1, state: "MERGED", createdAt, mergedAt: "2026-12-10T12:30:25.000Z" },
        { number: 2, state: "OPEN", createdAt, mergedAt: null },
        { number: 3, state: "CLOSED", createdAt, mergedAt: null },
      ]),
    ).toEqual({ total: 4, unidos: 1, abiertos: 1, cerrados: 1, noEncontrados: 1, segMediana: 9025 });
  });
});
