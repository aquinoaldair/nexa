import { describe, expect, it } from "vitest";
import { coverageSummary, shellQuote } from "./coverage.js";
import type { Detection } from "./detect.js";

const base: Detection = { stacks: ["Laravel 12"], warnings: [], suggestions: [], setup: "composer install" };
const text = (d: Partial<Detection>) => coverageSummary({ ...base, ...d }).join("\n");
const laravelTests = { check: "test" as const, what: "Pruebas del servidor", task: 'Agrega pruebas. Pon "php artisan test" en test: de .nexa.yml.' };

describe("coverageSummary: el cierre de nexa init", () => {
  it("flujo completo: lo que gana con cada pieza, sin recomendaciones", () => {
    const t = text({ build: "npm run build", test: "php artisan test", e2e: "npm run e2e", lint: "vendor/bin/pint --test" });
    expect(t).toContain("✓ test   cada criterio de la spec se comprueba corriendo el código");
    expect(t).toContain("✓ e2e    lo que se ve y se hace en la página se comprueba en un navegador real");
    expect(t).toContain("Flujo completo");
    expect(t).not.toContain("nexa task new");
  });

  it("sin pruebas: dice qué buscó, qué se pierde, y el task listo para copiar", () => {
    const t = text({ testsLookedFor: "PHPUnit y Pest", suggestions: [laravelTests] });
    expect(t).toContain("✗ test   no hay (busqué PHPUnit y Pest): nadie corre el código, solo lo revisa la IA");
    expect(t).toContain("fuente de la verdad");
    expect(t).toContain(`1. Pruebas del servidor\n     nexa task new 'Agrega pruebas. Pon "php artisan test" en test: de .nexa.yml.'`);
  });

  it("con pruebas del servidor pero no del front: a medias, y dice cuáles faltan", () => {
    const front = { check: "test" as const, what: "Pruebas del front", task: "x" };
    expect(text({ test: "php artisan test", suggestions: [front] })).toContain("◐ test   corren las que hay; faltan: pruebas del front");
  });

  it("pruebas que borrarían la base de desarrollo: no dice que no hay, remite al aviso", () => {
    expect(text({ testsUnsafe: true })).toContain("no lo propuse: las pruebas borrarían tu base de desarrollo");
  });

  it("navegador y lint solo aparecen si existen o si el stack los recomienda (un CLI no tiene páginas)", () => {
    const t = text({ test: "pytest" });
    expect(t).not.toContain("e2e");
    expect(t).not.toContain("lint");
    const web = text({ test: "npm test", suggestions: [{ check: "e2e", what: "Pruebas de navegador", task: "x" }] });
    expect(web).toContain("✗ e2e    no hay: lo que se ve en la página te queda como revisión manual");
  });

  it("shellQuote: nada se interpreta en la terminal", () => {
    expect(shellQuote("a `b` $HOME && c")).toBe("'a `b` $HOME && c'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });
});
