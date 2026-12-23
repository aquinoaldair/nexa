// La descripción del formato de la spec que recibe el redactor (spec_writer).
// Se GENERA a partir de las mismas listas que usa check-spec (check.ts): así lo que se le pide
// a la IA y lo que check-spec revisa nunca pueden contradecirse.

import { formatCapturesBullet, formatHowToCheck, formatManualBullet } from "./browser.js";
import { CAPTURES_SECTION, MANUAL_SECTION, RECOMMENDED_SECTIONS, REQUIRED_SECTIONS } from "./check.js";

// e2e: el comando de pruebas de navegador del proyecto, si tiene (cambia qué cuenta como revisión manual).
export function specFormatDescription(e2e?: string): string {
  const required = REQUIRED_SECTIONS.map((s) => `## ${s}`).join("\n");
  const recommended = RECOMMENDED_SECTIONS.map((s) => `## ${s}`).join("\n");

  return `La spec es un archivo Markdown con estas partes, en este orden:

\`\`\`markdown
# <Título: qué se va a hacer, en una línea>

${required}

${recommended}
## ${MANUAL_SECTION}${e2e ? `\n## ${CAPTURES_SECTION}` : ""}
\`\`\`

- Obligatorias (ninguna puede faltar ni quedar vacía): el título y ${REQUIRED_SECTIONS.map((s) => `"${s}"`).join(", ")}.
- Recomendadas: ${RECOMMENDED_SECTIONS.map((s) => `"${s}"`).join(", ")}.
${formatManualBullet(MANUAL_SECTION, e2e)}${formatCapturesBullet(CAPTURES_SECTION, e2e)}

Dentro de "Criterios de aceptación", cada criterio va así, numerados desde CA-1 sin saltos ni repetidos:

\`\`\`markdown
### CA-1 — <nombre corto>
- Dado <la situación inicial>
- Cuando <la acción>
- Entonces <el resultado que se puede observar o medir>
\`\`\`

${formatHowToCheck(e2e)}`;
}
