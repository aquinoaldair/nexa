// Valores por defecto "de fábrica". Son el nivel más bajo de prioridad:
//   defaults (aquí)  <  ~/.config/nexa/config.yml  <  .nexa.yml del proyecto
// Gracias a esto, nexa funciona aunque no exista ningún archivo de config.

import type { Agent, Role, RoleName } from "./schema.js";

// Plantillas verificadas contra el --help de cada CLI (dic 2026).
export const DEFAULT_AGENTS: Record<string, Agent> = {
  claude: {
    interactive: "claude {model_flag} {prompt}",
    headless: "claude -p {model_flag} {prompt}",
    model_flag: "--model {model}",
  },
  codex: {
    interactive: "codex {model_flag} {prompt}",
    headless: "codex exec {model_flag} {prompt}",
    model_flag: "--model {model}",
  },
  opencode: {
    interactive: "opencode {model_flag} --prompt {prompt}",
    headless: "opencode run {model_flag} {prompt}",
    model_flag: "--model {model}", // opencode espera formato proveedor/modelo
  },
};

// Claude programa, Codex revisa: un modelo distinto revisando atrapa más errores.
export const DEFAULT_ROLES: Record<RoleName, Role> = {
  planner: { agent: "claude" },
  spec_writer: { agent: "claude" },
  coder: { agent: "claude" },
  reviewer: { agent: "codex" },
};

export const DEFAULT_BASE_BRANCH = "main";
