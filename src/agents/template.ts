// Convertir una plantilla de agente en el comando EXACTO a ejecutar, como lista de argumentos (argv).
//
// La regla de seguridad más importante de nexa vive aquí:
//   1. Primero partimos la PLANTILLA en piezas (la plantilla la escribiste tú: es confiable).
//   2. Después metemos el PROMPT como UNA sola pieza, sin volver a partirlo ni interpretarlo.
// Así el prompt puede contener comillas, $, ; o saltos de línea y llega intacto al programa.
// Nunca se arma un string para una terminal.

import { ConfigError } from "../errors.js";
import type { Agent, PermissionLevel, Role } from "../config/schema.js";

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

export interface BuildOptions {
  model?: string;
  permission?: PermissionLevel; // las llaves; solo tiene sentido en headless
}

// Construye el argv final. argv[0] es el programa (p. ej. "claude"), el resto sus argumentos.
export function buildArgv(agentName: string, agent: Agent, mode: Mode, prompt: string, opts: BuildOptions = {}): string[] {
  const { model, permission } = opts;
  const template = agent[mode];
  const tokens = tokenize(template);
  const where = `la plantilla "${mode}" del agente "${agentName}"`;

  if (!tokens.some((t) => t.includes("{prompt}"))) {
    throw new ConfigError(`${where} no contiene {prompt}`);
  }
  if (model && !tokens.includes("{model_flag}")) {
    throw new ConfigError(`Se pidió el modelo "${model}" pero ${where} no tiene {model_flag}`);
  }
  if (model && !agent.model_flag) {
    throw new ConfigError(`Se pidió el modelo "${model}" pero el agente "${agentName}" no define model_flag`);
  }
  // Si un rol necesita llaves y no se le pueden dar, es mejor fallar ANTES de ejecutar:
  // sin ellas, la IA trabajaría sin poder escribir y fallaría de forma confusa.
  if (permission && !tokens.includes("{permission_flag}")) {
    throw new ConfigError(`Se necesita el permiso "${permission}" pero ${where} no tiene {permission_flag}`);
  }
  const permissionFlags = permission ? agent.permissions?.[permission] : undefined;
  if (permission && !permissionFlags) {
    throw new ConfigError(`El agente "${agentName}" no define permissions.${permission} en la config`);
  }

  const argv: string[] = [];
  for (const token of tokens) {
    if (token === "{model_flag}") {
      // Sin modelo, la pieza desaparece por completo; con modelo, se expande (p. ej. ["--model", "opus"]).
      if (model) argv.push(...tokenize(agent.model_flag!).map((t) => fill(t, { prompt, model })));
    } else if (token === "{permission_flag}") {
      // Igual: sin llaves desaparece; con llaves se expande (p. ej. ["--permission-mode", "acceptEdits"]).
      if (permissionFlags) argv.push(...tokenize(permissionFlags));
    } else {
      argv.push(fill(token, { prompt, model }));
    }
  }
  return argv;
}
