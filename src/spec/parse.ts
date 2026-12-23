// Leer una spec (Markdown) y convertirla en piezas: título, secciones y criterios de aceptación.
// Aquí NO se decide si la spec está bien o mal; eso lo hace check.ts. Separar "leer" de "juzgar"
// hace que cada parte sea más simple y más fácil de probar.

export interface Section {
  heading: string; // tal como está escrito, p. ej. "Criterios de aceptación"
  key: string; // normalizado para comparar, p. ej. "criterios de aceptacion"
  line: number; // línea donde empieza (1 = primera), para los mensajes de error
  body: string; // el texto debajo del título, hasta la siguiente sección
}

export interface Criterion {
  id: string | null; // "CA-1", o null si el título no tiene número
  title: string;
  line: number;
  dado: string | null; // null = la línea no existe; "" = existe pero vacía
  cuando: string | null;
  entonces: string | null;
  entoncesLine: number | null;
}

export interface ParsedSpec {
  title: string | null;
  sections: Section[];
  criteria: Criterion[];
}

// "Criterios de Aceptación " -> "criterios de aceptacion". Así no importan mayúsculas ni acentos.
export function normalizeHeading(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita acentos
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Marca qué líneas están dentro de un bloque de código (```). Ahí un "## algo" es solo un ejemplo,
// no una sección real del spec.
function codeFenceMask(lines: string[]): boolean[] {
  let inFence = false;
  return lines.map((l) => {
    if (/^\s*```/.test(l)) {
      inFence = !inFence;
      return true;
    }
    return inFence;
  });
}

const CRITERIA_KEY = "criterios de aceptacion";

export function parseSpec(text: string): ParsedSpec {
  const lines = text.split(/\r?\n/);
  const inCode = codeFenceMask(lines);

  let title: string | null = null;
  const sections: Section[] = [];
  let current: { section: Section; bodyLines: string[] } | null = null;

  const closeSection = () => {
    if (current) {
      current.section.body = current.bodyLines.join("\n");
      sections.push(current.section);
    }
  };

  lines.forEach((line, i) => {
    if (inCode[i]) {
      current?.bodyLines.push(line);
      return;
    }
    const h1 = /^#\s+(.+?)\s*$/.exec(line);
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h1 && title === null) {
      title = h1[1];
    } else if (h2) {
      closeSection();
      current = {
        section: { heading: h2[1], key: normalizeHeading(h2[1]), line: i + 1, body: "" },
        bodyLines: [],
      };
    } else {
      current?.bodyLines.push(line);
    }
  });
  closeSection();

  const criteriaSection = sections.find((s) => s.key === CRITERIA_KEY);
  const criteria = criteriaSection ? parseCriteria(criteriaSection) : [];

  return { title, sections, criteria };
}

// Dentro de "Criterios de aceptación", cada "### ..." es un criterio con sus líneas Dado/Cuando/Entonces.
function parseCriteria(section: Section): Criterion[] {
  const lines = section.body.split("\n");
  const inCode = codeFenceMask(lines);
  const criteria: Criterion[] = [];
  let c: Criterion | null = null;

  lines.forEach((line, i) => {
    if (inCode[i]) return;
    const lineNo = section.line + 1 + i;

    const h3 = /^###\s+(.+?)\s*$/.exec(line);
    if (h3) {
      // "CA-1 — Sumar un gol" -> id "CA-1", título "Sumar un gol". Acepta —, – o - como separador.
      const m = /^(CA-\d+)\b\s*[—–:-]?\s*(.*)$/i.exec(h3[1]);
      c = {
        id: m ? m[1].toUpperCase() : null,
        title: m ? m[2] : h3[1],
        line: lineNo,
        dado: null,
        cuando: null,
        entonces: null,
        entoncesLine: null,
      };
      criteria.push(c);
      return;
    }
    if (!c) return;

    // "- Dado un partido 0-0" (también acepta Dada/Dados/Dadas, con o sin viñeta, y negritas **Dado**).
    const step = /^\s*(?:[-*]\s*)?\**(Dad[oa]s?|Cuando|Entonces)\**:?\s*(.*)$/i.exec(line);
    if (!step) return;
    const word = step[1].toLowerCase();
    const value = step[2].trim();
    if (word.startsWith("dad")) c.dado = value;
    else if (word === "cuando") c.cuando = value;
    else {
      c.entonces = value;
      c.entoncesLine = lineNo;
    }
  });

  return criteria;
}

// Una línea por criterio, para mostrar la spec de un vistazo: "CA-1  La primera visita…".
export function criteriaOverview(spec: ParsedSpec): string[] {
  const width = Math.max(0, ...spec.criteria.map((c) => (c.id ?? "").length));
  return spec.criteria.map((c) => `${(c.id ?? "").padEnd(width)}  ${c.title}`.trim());
}

// Las viñetas de una sección, una por renglón ("- algo" o "- [ ] algo").
function sectionBullets(spec: ParsedSpec, heading: string): string[] {
  const s = spec.sections.find((x) => x.key === normalizeHeading(heading));
  if (!s) return [];
  return s.body
    .split("\n")
    .map((l) => l.match(/^\s*[-*]\s+(?:\[[ xX]\]\s+)?(.+)$/)?.[1]?.trim())
    .filter((l): l is string => Boolean(l));
}

// Los pendientes de la sección "Revisión manual" (lo que solo una persona puede comprobar),
// uno por viñeta, para ponerlos en el PR como lista.
export function manualChecks(spec: ParsedSpec): string[] {
  return sectionBullets(spec, "Revisión manual");
}

// Las pantallas de la sección "Capturas": lo que quien revise el PR debe ver, una por viñeta.
export function captureRequests(spec: ParsedSpec): string[] {
  return sectionBullets(spec, "Capturas");
}
