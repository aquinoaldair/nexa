import { describe, expect, it } from "vitest";
import { checkSpec } from "./check.js";
import { captureRequests, manualChecks, parseSpec } from "./parse.js";

// Una spec completa y correcta. Cada test la modifica para romper UNA regla.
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
  it("aprueba una spec completa, sin errores ni advertencias", () => {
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

describe("checkSpec: criterios que solo una persona puede comprobar", () => {
  const withCriterion = (dado: string, cuando: string, entonces: string) =>
    VALID.replace(
      "### CA-2 — Restar un gol\n- Dado un marcador 1-0\n- Cuando el operador presiona \"-1 local\"\n- Entonces el video muestra 0-0",
      `### CA-2 — Algo\n- Dado ${dado}\n- Cuando ${cuando}\n- Entonces ${entonces}`,
    );

  it("rechaza un criterio que se comprueba en el navegador", () => {
    const r = checkSpec(withCriterion("los contenedores encendidos", "se abre http://localhost:8000/inertia en el navegador", "se ve el título"));
    expect(r.ok).toBe(false);
    expect(messages(r, "errors")).toContain('CA-2: se comprueba en el navegador');
    expect(messages(r, "errors")).toContain('"## Revisión manual"');
  });

  it("rechaza revisar la consola con las herramientas de desarrollador", () => {
    const r = checkSpec(withCriterion("la página abierta", "se revisa la consola de las herramientas de desarrollador", "no hay errores"));
    expect(messages(r, "errors")).toContain("con las herramientas de desarrollador");
  });

  it("rechaza comprobaciones a mano o visuales", () => {
    expect(checkSpec(withCriterion("la app", "se prueba manualmente", "funciona el botón")).ok).toBe(false);
    expect(checkSpec(withCriterion("la app", "se mira", "el logo se ve centrado visualmente")).ok).toBe(false);
  });

  it("acepta un criterio que se comprueba leyendo el código o con una prueba", () => {
    const r = checkSpec(withCriterion("el componente de la página", "se lee su plantilla", "muestra la prop `mensaje` en un <h2>"));
    expect(r.ok).toBe(true);
  });

  it("la sección Revisión manual es opcional y no se trata como criterio", () => {
    const spec = VALID + "\n## Revisión manual\n- Abrir /inertia en el navegador y ver el título\n- [ ] La consola sin errores\n";
    const r = checkSpec(spec);
    expect(r.ok).toBe(true);
    expect(r.criteria).toEqual(["CA-1", "CA-2"]);
    expect(manualChecks(parseSpec(spec))).toEqual(["Abrir /inertia en el navegador y ver el título", "La consola sin errores"]);
  });

  it("sin sección Revisión manual, no hay pendientes", () => {
    expect(manualChecks(parseSpec(VALID))).toEqual([]);
  });
});

describe("checkSpec: con pruebas de navegador (commands.e2e)", () => {
  const e2e = { e2e: "npm run e2e" };
  const withCriterion = (dado: string, cuando: string, entonces: string) =>
    VALID.replace(
      "### CA-2 — Restar un gol\n- Dado un marcador 1-0\n- Cuando el operador presiona \"-1 local\"\n- Entonces el video muestra 0-0",
      `### CA-2 — Algo\n- Dado ${dado}\n- Cuando ${cuando}\n- Entonces ${entonces}`,
    );

  it("acepta criterios en el navegador y sobre su consola: una prueba de navegador los comprueba", () => {
    expect(checkSpec(withCriterion("la app en el navegador, en un celular", "toco el botón del menú", "aparece el enlace Inicio"), e2e).ok).toBe(true);
    expect(checkSpec(withCriterion("la página abierta", "se revisa la consola de las herramientas de desarrollador", "no hay errores"), e2e).ok).toBe(true);
  });

  it("sigue rechazando lo que solo hace una persona: a mano o a simple vista", () => {
    const r = checkSpec(withCriterion("la app", "se prueba manualmente", "funciona el botón"), e2e);
    expect(r.ok).toBe(false);
    expect(messages(r, "errors")).toContain("prueba de navegador");
    expect(checkSpec(withCriterion("la app", "se mira", "el logo se ve centrado a simple vista"), e2e).ok).toBe(false);
  });

  it("advierte de pendientes manuales que una prueba de navegador podría hacer, no de los gustos", () => {
    const spec =
      VALID +
      "\n## Revisión manual\n- En el celular, el botón abre el menú\n- La consola no muestra errores\n- El amarillo de la marca combina con el fondo oscuro\n";
    const r = checkSpec(spec, e2e);
    expect(r.ok).toBe(true);
    const w = messages(r, "warnings");
    expect(w).toContain('"En el celular, el botón abre el menú"');
    expect(w).toContain('"La consola no muestra errores"');
    expect(w).not.toContain("amarillo");
    // Sin pruebas de navegador, los pendientes manuales no se cuestionan.
    expect(messages(checkSpec(spec), "warnings")).not.toContain("prueba de navegador");
  });

  it("caso real (task #7 de BinniTaxi): avisa de lo comprobable y deja los gustos", () => {
    const items = [
      'En escritorio, en `/dashboard`: menú lateral oscuro con "BinniTaxi" en amarillo y el enlace "Inicio" marcado en amarillo',
      "Los enlaces del menú tienen una transición suave al pasar el mouse.",
      'La pestaña del navegador en `/dashboard` dice "Inicio - BinniTaxi" (un solo título, sin duplicar).',
      "En una pantalla chica, el menú lateral está escondido; el botón de hamburguesa lo abre y lo vuelve a cerrar.",
      "`/inertia` sigue mostrando el título y el mensaje, sin el menú lateral ni la barra superior.",
    ];
    const r = checkSpec(VALID + "\n## Revisión manual\n" + items.map((i) => `- ${i}`).join("\n") + "\n", e2e);
    expect(r.warnings.filter((w) => w.message.startsWith("Revisión manual")).length).toBe(4);
    expect(messages(r, "warnings")).not.toContain("transición suave");
  });
});

describe("checkSpec: criterios sobre cómo está escrito el código", () => {
  const crit = (n: number, cuando: string) => `### CA-${n} — C${n}\n- Dado el proyecto\n- Cuando ${cuando}\n- Entonces pasa algo medible ${n}\n`;
  const spec = (cuandos: string[]) =>
    VALID.replace(/## Criterios de aceptación[\s\S]*?## Fuera de alcance/, `## Criterios de aceptación\n\n${cuandos.map((c, i) => crit(i + 1, c)).join("\n")}\n## Fuera de alcance`);

  it("avisa si la mayoría se comprueba leyendo archivos", () => {
    const r = checkSpec(spec(["se lee app.js", "se lee composer.json", "se leen las props", "GET /x"]));
    expect(r.ok).toBe(true);
    expect(messages(r, "warnings")).toContain("3 de 4 criterios se comprueban leyendo archivos (CA-1, CA-2, CA-3)");
  });

  it("no avisa si son pocos", () => {
    const r = checkSpec(spec(["se lee package.json", "se hace GET /inertia", "se corre la prueba", "se ejecuta npm run build"]));
    expect(messages(r, "warnings")).not.toContain("leyendo archivos");
  });
});

describe("criteriaOverview", () => {
  it("una línea por criterio, con el id alineado y su título", async () => {
    const { criteriaOverview } = await import("./parse.js");
    expect(criteriaOverview(parseSpec(VALID))).toEqual(["CA-1  Sumar un gol al local", "CA-2  Restar un gol"]);
  });
});

describe("checkSpec: capturas", () => {
  const withCaptures = (body: string) => `${VALID}\n## Capturas\n${body}\n`;

  it("lee una pantalla por viñeta", () => {
    const spec = withCaptures("- Página principal (`/`)\n- Menú abierto en `/dashboard`, solo en celular");
    expect(captureRequests(parseSpec(spec))).toEqual(["Página principal (`/`)", "Menú abierto en `/dashboard`, solo en celular"]);
    expect(captureRequests(parseSpec(VALID))).toEqual([]);
  });

  it("con pruebas de navegador, no advierte nada", () => {
    const r = checkSpec(withCaptures("- Página principal (`/`)"), { e2e: "npm run e2e" });
    expect(r.ok).toBe(true);
    expect(r.warnings.filter((w) => w.message.includes("Capturas"))).toEqual([]);
  });

  it("sin pruebas de navegador, avisa que nadie las va a tomar (pero no rechaza la spec)", () => {
    const r = checkSpec(withCaptures("- Página principal (`/`)"));
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.message).join("\n")).toMatch(/Capturas.*nadie va a tomar/);
  });

  it("una sección sin viñetas se advierte", () => {
    const r = checkSpec(withCaptures("La página principal."), { e2e: "npm run e2e" });
    expect(r.warnings.map((w) => w.message).join("\n")).toMatch(/no tiene viñetas/);
  });
});
