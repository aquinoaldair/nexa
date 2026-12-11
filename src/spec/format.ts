// La descripción del formato del spec que recibe el dibujante (spec_writer).
// Se GENERA a partir de las mismas listas que usa el inspector (check.ts): así lo que se le pide
// a la IA y lo que el inspector revisa nunca pueden contradecirse.

import { RECOMMENDED_SECTIONS, REQUIRED_SECTIONS } from "./check.js";

export function specFormatDescription(): string {
  const required = REQUIRED_SECTIONS.map((s) => `## ${s}`).join("\n");
  const recommended = RECOMMENDED_SECTIONS.map((s) => `## ${s}`).join("\n");

  return `El spec es un archivo Markdown con estas partes, en este orden:

\`\`\`markdown
# <Título: qué se va a hacer, en una línea>

${required}

${recommended}
\`\`\`

- Obligatorias (ninguna puede faltar ni quedar vacía): el título y ${REQUIRED_SECTIONS.map((s) => `"${s}"`).join(", ")}.
- Recomendadas: ${RECOMMENDED_SECTIONS.map((s) => `"${s}"`).join(", ")}.

Dentro de "Criterios de aceptación", cada criterio va así, numerados desde CA-1 sin saltos ni repetidos:

\`\`\`markdown
### CA-1 — <nombre corto>
- Dado <la situación inicial>
- Cuando <la acción>
- Entonces <el resultado que se puede observar o medir>
\`\`\``;
}
