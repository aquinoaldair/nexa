import { describe, expect, it } from "vitest";
import { checkSpec } from "./check.js";

// Un spec completo y correcto. Cada test lo modifica para romper UNA regla.
const VALID = `# Mostrar el marcador durante la transmisión

## Problema
Quien se conecta tarde no sabe cómo va el partido.

## Qué debe hacer
- Mostrar equipos y goles en una esquina del video.

## Criterios de aceptación

### CA-1 — Sumar un gol al local
- Dado un partido 0-0
- Cuando el operador presiona "+1 local"
- Entonces el video muestra 1-0 en menos de 2 segundos

### CA-2 — Restar un gol
- Dado un marcador 1-0
- Cuando el operador presiona "-1 local"
- Entonces el video muestra 0-0

## Fuera de alcance
- Tiempo del partido y tarjetas.

## Contexto del código
- src/overlay/score.ts

## Supuestos
- El operador usa una sola pantalla.
`;

const messages = (r: ReturnType<typeof checkSpec>, level: "errors" | "warnings") => r[level].map((f) => f.message).join("\n");

describe("checkSpec", () => {
  it("aprueba un spec completo, sin errores ni advertencias", () => {
    const r = checkSpec(VALID);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.title).toBe("Mostrar el marcador durante la transmisión");
    expect(r.criteria).toEqual(["CA-1", "CA-2"]);
  });

  it("rechaza si falta el título", () => {
    const r = checkSpec(VALID.replace("# Mostrar el marcador durante la transmisión\n", ""));
    expect(r.ok).toBe(false);
    expect(messages(r, "errors")).toMatch(/Falta el título/);
  });

  it("rechaza si falta una sección obligatoria", () => {
    const r = checkSpec(VALID.replace("## Fuera de alcance\n- Tiempo del partido y tarjetas.\n", ""));
    expect(r.ok).toBe(false);
    expect(messages(r, "errors")).toMatch(/Falta la sección obligatoria "## Fuera de alcance"/);
  });

  it("rechaza una sección obligatoria vacía (los comentarios no cuentan)", () => {
    const r = checkSpec(VALID.replace("Quien se conecta tarde no sabe cómo va el partido.", "<!-- pendiente -->"));
    expect(messages(r, "errors")).toMatch(/"## Problema" está vacía/);
  });

  it("solo advierte si falta una sección recomendada", () => {
    const r = checkSpec(VALID.replace("## Supuestos\n- El operador usa una sola pantalla.\n", ""));
    expect(r.ok).toBe(true);
    expect(messages(r, "warnings")).toMatch(/recomendada "## Supuestos"/);
  });

  it("no le importan mayúsculas ni acentos en los títulos de sección", () => {
    const r = checkSpec(VALID.replace("## Criterios de aceptación", "## criterios de ACEPTACION"));
    expect(r.ok).toBe(true);
  });

  it('rechaza un criterio sin "Entonces"', () => {
    const r = checkSpec(VALID.replace("- Entonces el video muestra 0-0\n", ""));
    expect(r.ok).toBe(false);
    expect(messages(r, "errors")).toMatch(/CA-2: falta la línea "Entonces"/);
  });

  it("rechaza un criterio sin número", () => {
    const r = checkSpec(VALID.replace("### CA-2 — Restar un gol", "### Restar un gol"));
    expect(messages(r, "errors")).toMatch(/no tiene número/);
  });

  it("rechaza números repetidos", () => {
    const r = checkSpec(VALID.replace("### CA-2", "### CA-1"));
    expect(messages(r, "errors")).toMatch(/CA-1 está repetido/);
  });

  it("rechaza si no hay ningún criterio", () => {
    const start = VALID.indexOf("### CA-1");
    const end = VALID.indexOf("## Fuera de alcance");
    const r = checkSpec(VALID.slice(0, start) + "Pendiente.\n\n" + VALID.slice(end));
    expect(messages(r, "errors")).toMatch(/No hay criterios de aceptación/);
  });

  it('advierte cuando "Entonces" es vago, y dice en qué línea', () => {
    const r = checkSpec(VALID.replace("Entonces el video muestra 0-0", "Entonces el marcador funciona correctamente"));
    expect(r.ok).toBe(true);
    const w = r.warnings.find((f) => f.message.includes("frase vaga"));
    expect(w?.message).toMatch(/CA-2.*"funciona correctamente"/);
    expect(w?.line).toBe(19);
  });

  it("advierte si la numeración tiene huecos", () => {
    const r = checkSpec(VALID.replace("### CA-2", "### CA-3"));
    expect(messages(r, "warnings")).toMatch(/no van en orden/);
  });

  it("ignora encabezados dentro de bloques de código", () => {
    const withCode = VALID.replace("## Supuestos", "```\n## Problema\n```\n\n## Supuestos");
    expect(checkSpec(withCode).errors).toEqual([]);
  });
});
