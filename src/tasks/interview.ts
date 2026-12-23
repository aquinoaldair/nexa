// Cómo termina la entrevista, según dónde se hace.
//
//   En la terminal (nexa task new): nexa abre una sesión del planner; al terminar, la persona la cierra
//   y nexa sigue solo con el redactor.
//   En el chat (nexa task new --chat, lo usa la skill /nexa-new): la hace el agente con el que ya
//   platicas, con la misma guía. Al terminar, ese agente corre lo que sigue: nexa escribe la spec y
//   abre el task. Así aprovecha todo lo que ya se platicó en esa sesión.

import type { Profile } from "../config/schema.js";
import { shellQuote } from "../project/coverage.js";

// Cómo dividir un trabajo grande: la misma sección en la entrevista nueva y al retomarla.
export function divisionGuide(interviewFile: string): string {
  const dir = interviewFile.replace(/[^/]+$/, "partes/");
  return `## Si el trabajo es grande, divídelo

Divídelo cuando trae varias entregas que sirven por separado, o cuando juntaría más de unos 8 resultados que comprobar. Un cambio normal se queda en un solo encargo: no dividas por dividir.

- **Por función, no por capa:** cada parte termina en algo que se puede probar y unir sola. "Registrar pagos" y "recordar pagos por correo", sí; "la base de datos" y "las pantallas", no.
- **Dependencias solo de verdad:** una parte depende de otra si no puede funcionar sin ella. Si solo tocan los mismos archivos, no es una dependencia. Las que no dependen se pueden programar a la vez.
- **Propón la división** con sus partes, el orden, qué depende de qué y por qué, y espera a que la persona la apruebe. Explícale que una parte que depende de otra no se programa hasta que el PR de la primera esté unido.
- **Entrevista completa:** aclara todas las partes ahora. No habrá otra entrevista por parte.

Si la persona aprueba la división, al terminar escribe:

1. En \`${interviewFile}\`, el resumen general: el objetivo, la lista de partes y lo que queda fuera de todas.
2. Un archivo por parte en \`${dir}\`, numerados desde 1 en el orden en que se harán: \`1-registrar-pagos.md\`, \`2-recordatorio-por-correo.md\`… Cada uno lleva la estructura completa del resumen y se entiende solo. En "Depende de", nombra las partes anteriores así: \`- Parte 1\`.

Si ya no se divide, borra la carpeta \`${dir}\`.

`;
}

export function terminalClosing(file: string): string {
  return `Después dile a la persona, textualmente:\n\n"Listo, el resumen quedó en ${file}. Cierra esta sesión (por ejemplo con /exit) para que nexa continúe."`;
}

export function editClosing(file: string): string {
  return `Después dile a la persona, textualmente:\n\n"Listo, el resumen quedó actualizado en ${file}. Cierra esta sesión (por ejemplo con /exit) para que nexa continúe."`;
}

// El comando que escribe la spec con la entrevista ya guardada y, si queda aprobada, abre el task.
// open: false conserva el --no-open con el que se pidió la guía: es otro proceso y no lo recuerda.
export function drawCommand(slug: string, idea: string, open = true): string {
  return `nexa task new --slug ${slug} --reuse-interview ${open ? "" : "--no-open "}${shellQuote(idea)}`;
}

export function chatClosing(file: string, slug: string, idea: string, profile: Profile = "dev", open = true): string {
  const product = profile === "product";
  if (!open) return draftClosing(file, slug, idea, product);
  return [
    `Después dile a la persona que el resumen quedó en ${file} y que nexa va a escribir la spec y abrir el task. Corre, desde la carpeta del proyecto:`,
    "",
    `    ${drawCommand(slug, idea)}`,
    "",
    "nexa escribe la spec a partir del resumen, revisa que tenga todas sus partes y, si queda aprobada, abre el task: " +
      (product ? "crea el issue y sube la rama con la spec, para que lo tome quien programa." : "crea el issue, la rama y el worktree.") +
      " Tarda unos minutos: dale tiempo de sobra (en segundo plano, si puedes) y no lo cortes.",
    "",
    "Si el trabajo se dividió en partes, el comando es el mismo: nexa escribe y revisa la spec de todas, y si todas quedan aprobadas abre un task por parte, en orden. " +
      "Tarda unos minutos por parte. Al terminar, dile a la persona cuáles se pueden correr ya y cuáles esperan a que se una el PR de otra.",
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

// La persona pidió solo el borrador: se escribe la spec y no se publica nada.
function draftClosing(file: string, slug: string, idea: string, product: boolean): string {
  return [
    `Después dile a la persona que el resumen quedó en ${file} y que nexa va a escribir la spec, sin publicar nada. Corre, desde la carpeta del proyecto:`,
    "",
    `    ${drawCommand(slug, idea, false)}`,
    "",
    "Conserva `--no-open`: la persona pidió solo el borrador. nexa escribe la spec y la revisa, pero no crea el issue ni sube " +
      "la rama. Tarda unos minutos: dale tiempo de sobra (en segundo plano, si puedes) y no lo cortes.",
    "",
    `Al terminar, cuéntale a la persona${product ? ", en palabras sencillas y sin tecnicismos," : ""} lo que nexa imprimió: el título, los criterios de ` +
      "aceptación, las advertencias si hay, y dónde quedó la spec para que la lea. No escribas tú la spec ni la corrijas. " +
      "Si nexa la rechazó, dale el mensaje de nexa con la solución que trae.",
    "",
    "Si el trabajo se dividió en partes, el comando es el mismo y deja una spec por parte; el comando para abrirlo las abre todas, en orden.",
    "",
    `No abras el task por tu cuenta. Cuando la persona lo pida, se abre con \`nexa task open ${slug}\`. Si antes quiere ` +
      `cambiar algo, con \`nexa task edit ${slug} --no-open\`.`,
  ].join("\n");
}

// Lo que se imprime antes de la guía, para el agente del chat.
export const CHAT_PREFACE =
  "Guía de nexa para la entrevista. La haces tú, con la persona, aquí en el chat. Si en esta conversación ya se habló de la idea, úsalo: no vuelvas a preguntar lo que ya está dicho, confírmalo en tus resúmenes.";
