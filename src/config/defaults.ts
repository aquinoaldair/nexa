// Valores por defecto "de fábrica". Son el nivel más bajo de prioridad:
//   defaults (aquí)  <  ~/.config/nexa/config.yml  <  .nexa.yml del proyecto
// Gracias a esto, nexa funciona aunque no exista ningún archivo de config.

import type { Agent, EffortLevel, PermissionLevel, Role, RoleName } from "./schema.js";

// Plantillas y flags verificados contra el --help de cada CLI (dic 2026).
// {permission_flag} solo va en headless: en modo interactivo tú apruebas cada acción.
export const DEFAULT_AGENTS: Record<string, Agent> = {
  claude: {
    interactive: "claude {model_flag} {effort_flag} {prompt}",
    headless: "claude -p {model_flag} {effort_flag} {permission_flag} {prompt}",
    model_flag: "--model {model}",
    effort_flag: "--effort {effort}", // low, medium, high, xhigh, max
    permissions: {
      write: "--permission-mode acceptEdits", // edita archivos; no ejecuta comandos
      full: "--permission-mode bypassPermissions",
    },
  },
  codex: {
    interactive: "codex {model_flag} {effort_flag} {prompt}",
    headless: "codex exec {model_flag} {effort_flag} {permission_flag} {prompt}",
    model_flag: "--model {model}",
    effort_flag: "-c model_reasoning_effort={effort}", // minimal, low, medium, high, xhigh
    permissions: {
      write: "--sandbox workspace-write", // escribe solo dentro del proyecto, sin internet
      full: "--sandbox danger-full-access",
    },
  },
  opencode: {
    interactive: "opencode {model_flag} --prompt {prompt}",
    headless: "opencode run {model_flag} {permission_flag} {prompt}",
    model_flag: "--model {model}", // opencode espera formato proveedor/modelo
    // Sin effort_flag: en opencode el esfuerzo va en el modelo (proveedor/modelo#variante).
    permissions: {
      // opencode no distingue niveles desde la línea de comandos: ambos aprueban todo.
      write: "--auto",
      full: "--auto",
    },
  },
};

// Los cuatro roles usan claude por defecto. El reviewer corre en una sesión nueva, sin ver el
// razonamiento del coder, así que revisa con ojos frescos aunque sea el mismo agente.
export const DEFAULT_ROLES: Record<RoleName, Role> = {
  planner: { agent: "claude" },
  spec_writer: { agent: "claude" },
  coder: { agent: "claude" },
  reviewer: { agent: "claude" },
};

// El esfuerzo de cada rol si su config no dice otro. La entrevista y el plano son lo que más
// pesa en que un task salga bien a la primera, así que piensan más; el coder y el inspector
// tienen además la red de seguridad de los reintentos.
// Si el agente del rol no sabe recibir esfuerzo (por ejemplo opencode), este valor se ignora.
export const DEFAULT_EFFORT: Record<RoleName, EffortLevel> = {
  planner: "xhigh",
  spec_writer: "xhigh",
  coder: "high",
  reviewer: "high",
};

// Las llaves de cada rol cuando trabaja SOLO (headless). Fijas en el código a propósito:
// un error en la config no puede darle a un rol más permisos de los que necesita.
// El planner no aparece porque es interactivo: ahí tú apruebas cada acción.
export const ROLE_PERMISSIONS: Partial<Record<RoleName, PermissionLevel>> = {
  spec_writer: "write",
  reviewer: "write",
  coder: "full",
};

// Hasta cuánto puede trabajar el coder en un intento antes de que nexa lo corte (un límite de
// seguridad, no lo que se espera que tarde). Se puede cambiar por proyecto en .nexa.yml.
export const DEFAULT_CODER_MINUTES = 15;

export const DEFAULT_BASE_BRANCH = "main";
