// Leer los dos archivos de config, validarlos y combinarlos en un ResolvedConfig.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import type { ZodError, ZodType } from "zod";
import { ConfigError } from "../errors.js";
import { DEFAULT_AGENTS, DEFAULT_BASE_BRANCH, DEFAULT_CODER_MINUTES, DEFAULT_ROLES } from "./defaults.js";
import { findRepoRoot, globalConfigPath, PROJECT_CONFIG_FILE } from "./paths.js";
import {
  AgentSchema,
  GlobalConfigSchema,
  ProjectConfigSchema,
  ROLE_NAMES,
  type Agent,
  type ResolvedConfig,
} from "./schema.js";

// ConfigError vive en errors.ts; lo re-exportamos para quien ya lo importaba desde aquí.
export { ConfigError };

// Convierte los errores de zod en líneas legibles: "roles.coder.agent: Required".
function formatZodError(file: string, err: ZodError): string {
  const lines = err.issues.map((i) => `  - ${i.path.join(".") || "(raíz)"}: ${i.message}`);
  return `Config inválida en ${file}:\n${lines.join("\n")}`;
}

// Lee un YAML y lo valida contra un schema. Si el archivo no existe devuelve null.
function readConfigFile<T>(file: string, schema: ZodType<T>): T | null {
  if (!existsSync(file)) return null;
  let raw: unknown;
  try {
    raw = parseYaml(readFileSync(file, "utf8"));
  } catch (e) {
    throw new ConfigError(`YAML mal formado en ${file}: ${(e as Error).message}`);
  }
  // Un archivo vacío o solo con comentarios se parsea como null: lo tratamos como {}.
  const result = schema.safeParse(raw ?? {});
  if (!result.success) throw new ConfigError(formatZodError(file, result.error));
  return result.data;
}

export function loadConfig(cwd: string = process.cwd()): ResolvedConfig {
  const globalFile = globalConfigPath();
  const repoRoot = findRepoRoot(cwd);
  const projectFile = repoRoot ? join(repoRoot, PROJECT_CONFIG_FILE) : null;

  const global = readConfigFile(globalFile, GlobalConfigSchema);
  const project = projectFile ? readConfigFile(projectFile, ProjectConfigSchema) : null;

  // --- Agentes: merge campo por campo sobre los defaults ---
  // Así, si en el global solo cambias `default_model` de claude, las plantillas siguen saliendo
  // de los defaults. Un agente nuevo (p. ej. "gemini") debe traer todos sus campos obligatorios.
  const agents: Record<string, Agent> = { ...DEFAULT_AGENTS };
  for (const [name, partial] of Object.entries(global?.agents ?? {})) {
    const merged = { ...DEFAULT_AGENTS[name], ...partial };
    const check = AgentSchema.safeParse(merged);
    if (!check.success) {
      throw new ConfigError(formatZodError(`${globalFile} (agents.${name})`, check.error));
    }
    agents[name] = check.data;
  }

  // --- Roles: cada rol se REEMPLAZA completo, no se mezcla campo por campo ---
  // Razón: si el global dice coder={claude, opus} y el proyecto dice coder={codex},
  // mezclar daría {codex, opus}: un modelo de Claude pedido a Codex. Eso fallaría.
  const roles = { ...DEFAULT_ROLES, ...global?.roles, ...project?.roles };

  // Validación cruzada: cada rol debe apuntar a un agente que exista.
  for (const role of ROLE_NAMES) {
    const agentName = roles[role].agent;
    if (!agents[agentName]) {
      throw new ConfigError(
        `El rol "${role}" usa el agente "${agentName}", que no está definido.\n` +
          `Agentes disponibles: ${Object.keys(agents).join(", ")}`,
      );
    }
  }

  return {
    profile: global?.profile ?? "dev",
    agents,
    roles,
    base_branch: project?.base_branch ?? DEFAULT_BASE_BRANCH,
    commander: project?.commander ? { ...project.commander, url: global?.commander?.url } : undefined,
    forge: project?.forge,
    docker: project?.docker,
    commands: project?.commands ?? {},
    limits: { coder_minutes: project?.limits?.coder_minutes ?? DEFAULT_CODER_MINUTES },
    sources: {
      global: global ? globalFile : null,
      project: project ? projectFile : null,
    },
  };
}
