// check-spec, el revisor de formato del plano: revisa un spec ya leído y devuelve errores (lo rechazan) y advertencias (solo avisan).
// Son reglas fijas, sin IA: el mismo spec siempre da el mismo resultado.

import { normalizeHeading, parseSpec, type ParsedSpec } from "./parse.js";

// Si falta una, el spec se rechaza.
export const REQUIRED_SECTIONS = ["Problema", "Qué debe hacer", "Criterios de aceptación", "Fuera de alcance"];
// Si falta una, solo se advierte.
export const RECOMMENDED_SECTIONS = ["Contexto del código", "Supuestos"];
// Opcional: lo que solo una persona puede comprobar. No son criterios; van al PR como pendientes.
export const MANUAL_SECTION = "Revisión manual";

// Señales de un criterio que solo una persona puede comprobar. Ni las pruebas ni el inspector abren
// un navegador ni usan la app a mano: un criterio así se marcaría "no cumple" en cada intento.
const MANUAL_SIGNALS: [RegExp, string][] = [
  [/\bnavegador/, "en el navegador"],
  [/herramientas de desarrollador|\bdevtools\b/, "con las herramientas de desarrollador"],
  [/\bvisualmente\b|a simple vista/, "a la vista"],
  [/\bmanualmente\b|\ba mano\b/, "a mano"],
];

// Frases que no se pueden comprobar: ¿qué es "correctamente"? Se buscan solo en el "Entonces".
const VAGUE_PHRASES = [
  "funciona bien",
  "funcione bien",
  "funciona correctamente",
  "correctamente",
  "adecuadamente",
  "adecuado",
  "adecuada",
  "apropiadamente",
  "como se espera",
  "como debe",
  "de forma correcta",
  "de manera correcta",
  "sin problemas",
];

export interface Finding {
  level: "error" | "warning";
  line: number | null;
  message: string;
}

export interface CheckResult {
  ok: boolean; // true = sin errores (puede tener advertencias)
  title: string | null;
  criteria: string[]; // ids de los criterios encontrados
  errors: Finding[];
  warnings: Finding[];
}

// ¿Una sección está vacía? Ignora espacios y comentarios HTML (<!-- ... -->).
function isEmpty(body: string): boolean {
  return body.replace(/<!--[\s\S]*?-->/g, "").trim() === "";
}

export function checkParsed(spec: ParsedSpec): CheckResult {
  const errors: Finding[] = [];
  const warnings: Finding[] = [];
  const error = (line: number | null, message: string) => errors.push({ level: "error", line, message });
  const warn = (line: number | null, message: string) => warnings.push({ level: "warning", line, message });

  // --- Título ---
  if (!spec.title) error(1, 'Falta el título: la primera línea debe ser "# <qué se va a hacer>"');

  // --- Secciones duplicadas: ¿cuál de las dos vale? Es ambiguo, así que es error ---
  const seen = new Map<string, number>();
  for (const s of spec.sections) {
    if (seen.has(s.key)) error(s.line, `La sección "## ${s.heading}" está repetida (primera vez en la línea ${seen.get(s.key)})`);
    else seen.set(s.key, s.line);
  }

  // --- Secciones obligatorias y recomendadas ---
  for (const name of REQUIRED_SECTIONS) {
    const s = spec.sections.find((x) => x.key === normalizeHeading(name));
    if (!s) error(null, `Falta la sección obligatoria "## ${name}"`);
    else if (isEmpty(s.body)) error(s.line, `La sección "## ${name}" está vacía`);
  }
  for (const name of RECOMMENDED_SECTIONS) {
    if (!spec.sections.some((x) => x.key === normalizeHeading(name))) {
      warn(null, `Falta la sección recomendada "## ${name}"`);
    }
  }

  // --- Criterios de aceptación ---
  const hasCriteriaSection = spec.sections.some((x) => x.key === normalizeHeading("Criterios de aceptación"));
  if (hasCriteriaSection && spec.criteria.length === 0) {
    error(null, 'No hay criterios de aceptación: cada uno empieza con "### CA-1 — <nombre>"');
  }

  const ids = new Map<string, number>();
  for (const c of spec.criteria) {
    const label = c.id ?? `"${c.title}"`;
    if (!c.id) error(c.line, `El criterio ${label} no tiene número: escríbelo como "### CA-<número> — ${c.title}"`);
    else if (ids.has(c.id)) error(c.line, `El número ${c.id} está repetido (primera vez en la línea ${ids.get(c.id)})`);
    else ids.set(c.id, c.line);

    for (const [part, value] of [
      ["Dado", c.dado],
      ["Cuando", c.cuando],
      ["Entonces", c.entonces],
    ] as const) {
      if (value === null) error(c.line, `${label}: falta la línea "${part}"`);
      else if (value === "") error(c.line, `${label}: la línea "${part}" está vacía`);
    }

    const whole = [c.dado, c.cuando, c.entonces].filter(Boolean).join(" ").toLowerCase();
    const manual = MANUAL_SIGNALS.find(([re]) => re.test(whole));
    if (manual) {
      error(
        c.line,
        `${label}: se comprueba ${manual[1]}, y ni las pruebas ni el inspector pueden hacerlo. Reescríbelo para ` +
          `que se compruebe con una prueba, un comando o leyendo el código; si de verdad solo lo puede ver ` +
          `una persona, pásalo a "## ${MANUAL_SECTION}" (ahí no es un criterio).`,
      );
    }

    if (c.entonces) {
      const lower = c.entonces.toLowerCase();
      const vague = VAGUE_PHRASES.find((p) => lower.includes(p));
      if (vague) {
        warn(c.entoncesLine, `${label}: "Entonces" usa una frase vaga ("${vague}"). Describe un resultado que se pueda comprobar`);
      }
    }
  }

  // --- Criterios sobre cómo está escrito el código, no sobre qué hace (solo advertencia) ---
  // "Cuando se lee app.js…": se comprueban leyendo archivos, y suelen terminar en pruebas frágiles
  // que buscan texto en el código. Unos pocos están bien; muchos dicen que el plano describe el cómo.
  const reading = spec.criteria.filter((c) => /^se (lee|leen|revisa|revisan|abre|abren)\b/i.test(c.cuando ?? ""));
  if (reading.length >= 3 && reading.length * 2 > spec.criteria.length) {
    warn(
      null,
      `${reading.length} de ${spec.criteria.length} criterios se comprueban leyendo archivos ` +
        `(${reading.map((c) => c.id ?? c.title).join(", ")}). Los criterios deben decir qué pasa, no cómo está escrito el código`,
    );
  }

  // --- Numeración: CA-1, CA-2, CA-3... sin huecos (solo advertencia) ---
  const nums = [...ids.keys()].map((id) => Number(id.slice(3)));
  const expected = nums.map((_, i) => i + 1);
  if (nums.length && nums.join() !== expected.join()) {
    warn(null, `Los criterios no van en orden 1, 2, 3...: ${[...ids.keys()].join(", ")}`);
  }

  return { ok: errors.length === 0, title: spec.title, criteria: [...ids.keys()], errors, warnings };
}

export function checkSpec(text: string): CheckResult {
  return checkParsed(parseSpec(text));
}
