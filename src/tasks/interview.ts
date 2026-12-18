// Cómo termina la entrevista, según dónde se hace.
//
//   En la terminal (nexa task new): nexa abre una sesión del planner; al terminar, la persona la cierra
//   y nexa sigue solo con el dibujante.
//   En el chat (nexa task new --chat, lo usa la skill /nexa-new): la hace el agente con el que ya
//   platicas, con la misma guía. Al terminar, ese agente corre lo que sigue: nexa dibuja el plano y
//   el agente pregunta si se abre. Así aprovecha todo lo que ya se platicó en esa sesión.

import { shellQuote } from "../project/coverage.js";

export function terminalClosing(file: string): string {
  return `Después dile a la persona, textualmente:\n\n"Listo, el resumen quedó en ${file}. Cierra esta sesión (por ejemplo con /exit) para que nexa continúe."`;
}

// El comando que dibuja el plano con la entrevista ya guardada.
export function drawCommand(slug: string, idea: string): string {
  return `nexa task new --slug ${slug} --reuse-interview --no-open ${shellQuote(idea)}`;
}

export function chatClosing(file: string, slug: string, idea: string): string {
  return [
    `Después dile a la persona que el resumen quedó en ${file} y que nexa va a dibujar el plano. Corre, desde la carpeta del proyecto:`,
    "",
    `    ${drawCommand(slug, idea)}`,
    "",
    "nexa escribe el plano a partir del resumen y revisa que tenga todas sus partes. Tarda unos minutos: dale tiempo de sobra (en segundo plano, si puedes) y no lo cortes.",
    "",
    "Al terminar, cuéntale a la persona lo que nexa imprimió: el título del plano, sus criterios de aceptación y las advertencias, si hay. No escribas tú el plano ni lo corrijas. Si nexa lo rechazó, dile por qué y lo que nexa propone.",
    "",
    `Si el plano quedó aprobado, pregúntale si lo abre ya: eso crea el issue, la rama y la mesa de trabajo del task. Solo si dice que sí, corre \`nexa task open ${slug}\` y dile el número del task y que el siguiente paso es \`nexa task run <número>\`.`,
  ].join("\n");
}

// Lo que se imprime antes de la guía, para el agente del chat.
export const CHAT_PREFACE =
  "Guía de nexa para la entrevista. La haces tú, con la persona, aquí en el chat. Si en esta conversación ya se habló de la idea, úsalo: no vuelvas a preguntar lo que ya está dicho, confírmalo en tus resúmenes.";
