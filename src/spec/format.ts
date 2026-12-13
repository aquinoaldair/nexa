// La descripción del formato del spec que recibe el dibujante (spec_writer).
// Se GENERA a partir de las mismas listas que usa check-spec (check.ts): así lo que se le pide
// a la IA y lo que check-spec revisa nunca pueden contradecirse.

import { MANUAL_SECTION, RECOMMENDED_SECTIONS, REQUIRED_SECTIONS } from "./check.js";

export function specFormatDescription(): string {
  const required = REQUIRED_SECTIONS.map((s) => `## ${s}`).join("\n");
  const recommended = RECOMMENDED_SECTIONS.map((s) => `## ${s}`).join("\n");

  return `El spec es un archivo Markdown con estas partes, en este orden:

\`\`\`markdown
# <Título: qué se va a hacer, en una línea>

${required}

${recommended}
## ${MANUAL_SECTION}
\`\`\`

- Obligatorias (ninguna puede faltar ni quedar vacía): el título y ${REQUIRED_SECTIONS.map((s) => `"${s}"`).join(", ")}.
- Recomendadas: ${RECOMMENDED_SECTIONS.map((s) => `"${s}"`).join(", ")}.
- Opcional: "${MANUAL_SECTION}", una viñeta por cada cosa que solo una persona puede comprobar (cómo se ve
  en el navegador, la consola del navegador, una animación). No son criterios: van al PR como pendientes
  para la persona. Úsala solo para eso; si algo se puede comprobar con una prueba, es un criterio.

Dentro de "Criterios de aceptación", cada criterio va así, numerados desde CA-1 sin saltos ni repetidos:

\`\`\`markdown
### CA-1 — <nombre corto>
- Dado <la situación inicial>
- Cuando <la acción>
- Entonces <el resultado que se puede observar o medir>
\`\`\`

Cada criterio describe QUÉ debe pasar (un comportamiento), no cómo está escrito el código, y se tiene que
poder comprobar SIN una persona: de preferencia con una prueba que ejecute el código, o con un comando del
proyecto (build, lint, test). Ni las pruebas ni el inspector abren un navegador, miran la pantalla ni usan la
app a mano: check-spec rechaza criterios que dependan de eso.`;
}
