// Convertir una plantilla de agente en el comando EXACTO a ejecutar, como lista de argumentos (argv).
//
// La regla de seguridad más importante de nexa vive aquí:
//   1. Primero partimos la PLANTILLA en piezas (la plantilla la escribiste tú: es confiable).
//   2. Después metemos el PROMPT como UNA sola pieza, sin volver a partirlo ni interpretarlo.
// Así el prompt puede contener comillas, $, ; o saltos de línea y llega intacto al programa.
// Nunca se arma un string para una terminal.

import { ConfigError } from "../errors.js";
import type { Agent, Role } from "../config/schema.js";

// Parte una plantilla en piezas por espacios, respetando "comillas dobles" y 'simples'.
// No hace NADA más: no expande $VARIABLES, no interpreta ; ni |. Es intencionalmente tonto.
export function tokenize(template: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inToken = false;
  let quote: '"' | "'" | null = null;

  for (const ch of template) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
    } else if (/\s/.test(ch)) {
      if (inToken) tokens.push(current);
      current = "";
      inToken = false;
    } else {
      current += ch;
      inToken = true;
    }
  }
  if (quote) throw new ConfigError(`Plantilla con comillas sin cerrar: ${template}`);
  if (inToken) tokens.push(current);
  return tokens;
}

// Reemplaza {prompt} y {model} dentro de UNA pieza, en una sola pasada.
// Una sola pasada importa: si el prompt contiene el texto "{model}", no debe reemplazarse.
function fill(token: string, values: { prompt: string; model?: string }): string {
  return token.replace(/\{(prompt|model)\}/g, (_match, key: "prompt" | "model") => {
    const value = values[key];
    if (value === undefined) throw new ConfigError(`La plantilla usa {${key}} pero no hay valor para él`);
    return value;
  });
}

// El modelo que toca: el del rol > el default del agente > ninguno (el CLI usa el suyo).
export function resolveModel(role: Role, agent: Agent): string | undefined {
  return role.model ?? agent.default_model;
}

export type Mode = "interactive" | "headless";

// Construye el argv final. argv[0] es el programa (p. ej. "claude"), el resto sus argumentos.
export function buildArgv(agentName: string, agent: Agent, mode: Mode, prompt: string, model?: string): string[] {
  const template = agent[mode];
  const tokens = tokenize(template);

  if (!tokens.some((t) => t.includes("{prompt}"))) {
    throw new ConfigError(`La plantilla "${mode}" del agente "${agentName}" no contiene {prompt}`);
  }
  if (model && !tokens.includes("{model_flag}")) {
    throw new ConfigError(
      `Se pidió el modelo "${model}" pero la plantilla "${mode}" del agente "${agentName}" no tiene {model_flag}`,
    );
  }
  if (model && !agent.model_flag) {
    throw new ConfigError(`Se pidió el modelo "${model}" pero el agente "${agentName}" no define model_flag`);
  }

  const argv: string[] = [];
  for (const token of tokens) {
    if (token === "{model_flag}") {
      // Sin modelo, la pieza desaparece por completo; con modelo, se expande (p. ej. ["--model", "opus"]).
      if (model) argv.push(...tokenize(agent.model_flag!).map((t) => fill(t, { prompt, model })));
    } else {
      argv.push(fill(token, { prompt, model }));
    }
  }
  return argv;
}
