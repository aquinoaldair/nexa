import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  historyPath,
  isTestPath,
  median,
  parseNumstat,
  readHistory,
  recordAttempt,
  summarize,
  type AttemptEntry,
} from "./history.js";

// Un intento de ejemplo; cada prueba cambia solo lo que le importa.
function attempt(over: Partial<AttemptEntry>): AttemptEntry {
  return {
    v: 1,
    at: "2026-12-12T10:00:00.000Z",
    corrida: "2026-12-12T09:00:00.000Z",
    nexa: "0.3.0",
    task: 1,
    titulo: "Bloquear cuenta",
    intento: 1,
    coder: { agente: "claude" },
    resultado: "entregado",
    seg: { coder: 100, revisor: 20, total: 130 },
    ...over,
  };
}

describe("isTestPath", () => {
  it("reconoce las convenciones de prueba de cada stack", () => {
    for (const p of [
      "src/login.test.ts",
      "src/Login.spec.jsx",
      "src/__tests__/login.js",
      "tests/Feature/LoginTest.php",
      "app/LoginTest.php",
      "test/widget_test.dart",
      "pkg/login_test.go",
      "tests/test_login.py",
      "spec/models/user_spec.rb",
    ])
      expect(isTestPath(p), p).toBe(true);
  });

  it("no confunde código normal con pruebas", () => {
    for (const p of ["src/login.ts", "app/Http/LoginController.php", "lib/contest.dart", "src/testimonials.vue", "README.md"])
      expect(isTestPath(p), p).toBe(false);
  });
});

describe("parseNumstat", () => {
  it("suma líneas, cuenta archivos y pruebas, y tolera binarios", () => {
    const out = "10\t2\tsrc/login.ts\n30\t0\tsrc/login.test.ts\n-\t-\tpublic/logo.png\n";
    expect(parseNumstat(out)).toEqual({ archivos: 3, agregadas: 40, borradas: 2, pruebas: 1 });
  });

  it("un cambio vacío da ceros", () => {
    expect(parseNumstat("")).toEqual({ archivos: 0, agregadas: 0, borradas: 0, pruebas: 0 });
  });
});

describe("recordAttempt y readHistory", () => {
  it("agrega una línea por intento y la vuelve a leer", () => {
    const dir = mkdtempSync(join(tmpdir(), "nexa-history-"));
    recordAttempt(dir, attempt({ resultado: "falla_check", checks_fallidos: ["test"] }));
    recordAttempt(dir, attempt({ intento: 2 }));
    const lines = readFileSync(historyPath(dir), "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    const { entries, unreadable } = readHistory(dir);
    expect(entries.map((e) => e.resultado)).toEqual(["falla_check", "entregado"]);
    expect(unreadable).toBe(0);
  });

  it("cuenta aparte las líneas rotas en vez de tronar", () => {
    const dir = mkdtempSync(join(tmpdir(), "nexa-history-"));
    recordAttempt(dir, attempt({}));
    appendFileSync(historyPath(dir), "no es json\n{\"v\":99}\n");
    const { entries, unreadable } = readHistory(dir);
    expect(entries).toHaveLength(1);
    expect(unreadable).toBe(2);
  });

  it("sin historial devuelve vacío", () => {
    const dir = mkdtempSync(join(tmpdir(), "nexa-history-"));
    expect(readHistory(dir)).toEqual({ entries: [], events: [], unreadable: 0 });
  });
});

describe("summarize", () => {
  const A = "2026-12-12T09:00:00.000Z";
  const B = "2026-12-12T11:00:00.000Z";
  const C = "2026-12-12T13:00:00.000Z";
  const D = "2026-12-12T15:00:00.000Z";
  const entries: AttemptEntry[] = [
    // Task 1: falla el check, luego el revisor, luego entrega (3 intentos), sin pruebas
    attempt({ corrida: A, intento: 1, resultado: "falla_check", checks_fallidos: ["test"], seg: { coder: 50, total: 60 } }),
    attempt({ corrida: A, intento: 2, resultado: "no_pasa", criterios_fallidos: ["CA-2"], hallazgos_bloquean: 1, seg: { coder: 40, revisor: 20, total: 70 } }),
    attempt({
      corrida: A,
      intento: 3,
      resultado: "entregado",
      seg: { coder: 30, revisor: 20, total: 70 },
      cambio: { archivos: 2, agregadas: 20, borradas: 1, pruebas: 0 },
    }),
    // Task 2: entrega al primer intento, con pruebas
    attempt({ corrida: B, task: 2, titulo: "Otro", cambio: { archivos: 3, agregadas: 80, borradas: 0, pruebas: 1 }, seg: { coder: 200, total: 300 } }),
    // Task 3: agota los 5 intentos fallando el check
    ...[1, 2, 3, 4, 5].map((n) => attempt({ corrida: C, task: 3, intento: n, resultado: "falla_check", checks_fallidos: ["test"] })),
    // Task 4: el coder truena
    attempt({ corrida: D, task: 4, resultado: "error", detalle: "El coder terminó con error (código 1):" }),
  ];
  const h = summarize(entries, 5);

  it("agrupa por corrida, de la más reciente a la más vieja", () => {
    expect(h.corridas.map((c) => `${c.task}:${c.final}:${c.intentos}`)).toEqual(["4:error:1", "3:falla_check:5", "2:entregado:1", "1:entregado:3"]);
    expect(h.corridas[3].seg).toBe(200);
  });

  it("cuenta entregadas, agotadas y detenidas", () => {
    expect([h.entregadas, h.agotadas, h.detenidas]).toEqual([2, 1, 1]);
    expect(h.intentosPorEntrega.sort()).toEqual([1, 3]);
  });

  it("ordena lo que más hace fallar", () => {
    expect(h.fallas[0]).toEqual({ motivo: "task check: test", veces: 6 });
    expect(h.fallas.map((f) => f.motivo)).toContain("revisor: criterio sin cumplir");
    expect(h.fallas.map((f) => f.motivo)).toContain("revisor: hallazgo que bloquea");
    expect(h.fallas.map((f) => f.motivo)).toContain("se detuvo: El coder terminó con error (código 1):");
  });

  it("detecta entregas que no tocaron archivos de prueba", () => {
    expect(h.entregasSinPruebas).toBe(1);
  });

  it("dos corridas del mismo task no se mezclan", () => {
    const again = summarize([attempt({ corrida: A, resultado: "error" }), attempt({ corrida: B })], 5);
    expect(again.corridas).toHaveLength(2);
  });
});

describe("median", () => {
  it("par, impar y vacío", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});
