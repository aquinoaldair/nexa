// Lo que cambia con `profile: product` (quien no programa) en los textos de la entrevista y del redactor.
// Viven juntos para que los dos usen la misma marca: el entrevistador anota "(sin confirmar)" cada
// decisión técnica que tomó solo, y el redactor manda todas esas a "Supuestos", donde quien programa
// las ve en el issue antes de correr el task. Para dev no agregan nada: los textos quedan como siempre.

import type { Profile } from "../config/schema.js";

export const UNCONFIRMED = "(sin confirmar)";

// Para el entrevistador (planner y planner-edit). Termina en línea en blanco: va antes del siguiente
// título de la guía.
export function profileSection(profile: Profile): string {
  if (profile !== "product") return "";
  return [
    "## Con quién hablas",
    "",
    "La persona no programa: es de producto (por ejemplo, quien lleva el proyecto). Conoce el negocio y a quienes usan la app, no el código. Habla con ella de la tarea, no de cómo se hace:",
    "",
    "- Usa las palabras de quien usa la app: pantallas, botones, listas, formularios, mensajes y quién puede hacer qué.",
    '- Sin términos técnicos: nada de tabla, columna, migración, modelo, endpoint, API, ruta, controlador, componente, request, backend o frontend, ni nombres de archivos, clases o funciones. Si una idea técnica importa, dila en palabras de todos los días: "dónde se guarda", no "en qué tabla".',
    `- No le pidas decisiones técnicas (cómo se guarda un dato, qué librería usar, cómo se organiza el código). Decide tú con lo que ves en el código y anótalo en "Decisiones tomadas" con la marca "${UNCONFIRMED}" al final, para que lo revise quien programa. Si no puedes decidirlo, va en "Dudas abiertas".`,
    "- Pregúntale lo que solo ella sabe: para qué sirve, quién lo usa, qué debe pasar en cada caso (también cuando algo sale mal) y qué queda fuera.",
    "- Cuando cuentes lo que encontraste en el código, di lo que la app hace hoy, no dónde está.",
    '- Los "Archivos relevantes" del resumen los llenas tú, leyendo el código: no se los preguntes ni se los menciones.',
    "",
    "",
  ].join("\n");
}

// Para el redactor (spec-writer): una viñeta más en sus reglas, justo después de las de "Supuestos".
export function specWriterProfileRule(profile: Profile): string {
  if (profile !== "product") return "";
  return (
    `- La entrevista fue con alguien que no programa. Las decisiones técnicas las tomó el entrevistador solo y van marcadas "${UNCONFIRMED}" en el resumen: ` +
    'ponlas todas en "Supuestos", aunque estén en "Decisiones tomadas", para que quien programa las revise antes de correr el task. ' +
    "Lo que decidió la persona (qué debe pasar, para quién, qué queda fuera) no va ahí: eso ya está acordado.\n"
  );
}
