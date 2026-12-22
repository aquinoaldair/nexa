// Cómo termina la entrevista, según dónde se hace.
//
//   En la terminal (nexa task new): nexa abre una sesión del planner; al terminar, la persona la cierra
//   y nexa sigue solo con el redactor.
//   En el chat (nexa task new --chat, lo usa la skill /nexa-new): la hace el agente con el que ya
//   platicas, con la misma guía. Al terminar, ese agente corre lo que sigue: nexa escribe la spec y
//   abre el task. Así aprovecha todo lo que ya se platicó en esa sesión.

import type { Profile } from "../config/schema.js";
import { shellQuote } from "../project/coverage.js";

export function terminalClosing(file: string): string {
  return `Después dile a la persona, textualmente:\n\n"Listo, el resumen quedó en ${file}. Cierra esta sesión (por ejemplo con /exit) para que nexa continúe."`;
}

// El comando que escribe la spec con la entrevista ya guardada y, si queda aprobada, abre el task.
export function drawCommand(slug: string, idea: string): string {
  return `nexa task new --slug ${slug} --reuse-interview ${shellQuote(idea)}`;
}

export function chatClosing(file: string, slug: string, idea: string, profile: Profile = "dev"): string {
  const product = profile === "product";
  return [
    `Después dile a la persona que el resumen quedó en ${file} y que nexa va a escribir la spec y abrir el task. Corre, desde la carpeta del proyecto:`,
    "",
    `    ${drawCommand(slug, idea)}`,
    "",
    "nexa escribe la spec a partir del resumen, revisa que tenga todas sus partes y, si queda aprobada, abre el task: " +
      (product ? "crea el issue y sube la rama con la spec, para que lo tome quien programa." : "crea el issue, la rama y el worktree.") +
      " Tarda unos minutos: dale tiempo de sobra (en segundo plano, si puedes) y no lo cortes.",
    "",
    (product
      ? "Al terminar, cuéntale a la persona, en palabras sencillas y sin tecnicismos, lo que nexa imprimió: el título, qué se va a comprobar (los criterios de aceptación), las advertencias si hay, y el número y el link del task."
      : "Al terminar, cuéntale a la persona lo que nexa imprimió: el título de la spec, sus criterios de aceptación, las advertencias si hay, y el número y el link del task.") +
      " No escribas tú la spec ni la corrijas. Si nexa la rechazó o algo falló al abrirlo, dale el mensaje de nexa con la solución que trae.",
    "",
    (product
      ? "Dile que quien programa lo corre con `nexa task run <número>`."
      : "Dile que el siguiente paso es `nexa task run <número>`.") +
      " Si quiere cambiar algo de lo acordado, se hace con `nexa task edit <número>`: actualiza la spec en su rama y en el issue.",
  ].join("\n");
}

// Lo que se imprime antes de la guía, para el agente del chat.
export const CHAT_PREFACE =
  "Guía de nexa para la entrevista. La haces tú, con la persona, aquí en el chat. Si en esta conversación ya se habló de la idea, úsalo: no vuelvas a preguntar lo que ya está dicho, confírmalo en tus resúmenes.";
