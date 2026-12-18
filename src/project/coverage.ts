// El cierre de `nexa init`: qué comprueba nexa en cada task, qué gana el dev con cada pieza y, para
// lo que falta, el task que lo agrega, listo para copiar. Lógica pura, sin ejecutar nada.
//
// La idea: que nexa sea la fuente de la verdad. Lo que nexa no comprueba le queda al dev como
// revisión manual en cada PR; cuanto más completo el flujo, menos depende de "pruébalo tú".

import type { Detection } from "./detect.js";

// Para la terminal: entre comillas simples nada se interpreta (ni `, ni $, ni &&).
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

const row = (mark: string, name: string, text: string) => `  ${mark} ${name.padEnd(5)}  ${text}`;

export function coverageSummary(d: Detection): string[] {
  const missing = (check: string) => d.suggestions.filter((s) => s.check === check);
  const lines = ["Lo que nexa comprueba antes de entregar cada task (lo demás te toca revisarlo a ti en cada PR):"];

  lines.push(
    d.setup
      ? row("✓", "setup", "cada task arranca en su propio worktree, con las dependencias instaladas")
      : row("✗", "setup", "no hay: el coder empieza sin dependencias instaladas"),
  );
  if (d.build) lines.push(row("✓", "build", "si el código no compila, el task no se entrega"));

  const testsMissing = missing("test");
  if (d.test && !testsMissing.length) {
    lines.push(row("✓", "test", "cada criterio de la spec se comprueba corriendo el código; si algo falla, no se entrega"));
  } else if (d.test) {
    lines.push(row("◐", "test", `corren las que hay; faltan: ${testsMissing.map((s) => s.what.toLowerCase()).join(", ")}`));
  } else if (d.testsUnsafe) {
    lines.push(row("✗", "test", "no lo propuse: las pruebas borrarían tu base de desarrollo (mira el aviso de arriba)"));
  } else {
    const looked = d.testsLookedFor ? ` (busqué ${d.testsLookedFor})` : "";
    lines.push(row("✗", "test", `no hay${looked}: nadie corre el código, solo lo revisa la IA`));
  }

  if (d.e2e) lines.push(row("✓", "e2e", "lo que se ve y se hace en la página se comprueba en un navegador real, no a mano"));
  else if (missing("e2e").length) lines.push(row("✗", "e2e", "no hay: lo que se ve en la página te queda como revisión manual"));

  if (d.lint) lines.push(row("✓", "lint", "cada cambio respeta el estilo del proyecto, y el revisor no gasta su revisión en eso"));
  else if (missing("lint").length) lines.push(row("✗", "lint", "no hay: cada intento escribe con su propio estilo"));

  if (!d.suggestions.length) {
    lines.push("", "Flujo completo: nexa comprueba cada task de punta a punta.");
    return lines;
  }
  lines.push("", "Para que nexa sea la fuente de la verdad, agrega lo que falta. Un task para cada uno, en este orden:");
  d.suggestions.forEach((s, i) => lines.push("", `  ${i + 1}. ${s.what}`, `     nexa task new ${shellQuote(s.task)}`));
  return lines;
}
