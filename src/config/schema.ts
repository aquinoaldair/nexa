// La "forma" de la configuración de nexa, definida con zod.
// zod valida datos en tiempo de ejecución y además nos da los tipos de TypeScript gratis
// (z.infer), así la validación y los tipos nunca se desincronizan.

import { z } from "zod";

// Los cuatro roles donde interviene una IA. Todo lo demás en nexa es código determinista.
export const ROLE_NAMES = ["planner", "spec_writer", "coder", "reviewer"] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

// Niveles de permiso ("llaves"). Qué nivel recibe cada rol lo decide nexa, no la config:
//   write  leer el proyecto y escribir archivos (spec_writer, reviewer)
//   full   además ejecutar comandos, como los tests (coder)
export const PERMISSION_LEVELS = ["write", "full"] as const;

// Niveles de esfuerzo: cuánto razona la IA antes de responder. Cada agente acepta los suyos
// (claude: low…max; codex: minimal…xhigh); un valor que el agente no acepte lo rechaza su CLI.
export const EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];
export type PermissionLevel = (typeof PERMISSION_LEVELS)[number];

// Un agente = cómo invocar un CLI de IA en sus dos modos.
// Placeholders que nexa reemplaza:
//   {prompt}           el texto con las instrucciones
//   {model_flag}       se sustituye por `model_flag` (con {model} rellenado) o desaparece si no hay modelo
//   {effort_flag}      se sustituye por `effort_flag` (con {effort} rellenado) o desaparece si no hay esfuerzo
//   {permission_flag}  se sustituye por permissions.<nivel> o desaparece si el rol no pide llaves
export const AgentSchema = z
  .object({
    interactive: z.string().min(1),
    headless: z.string().min(1),
    model_flag: z.string().min(1).optional(),
    default_model: z.string().min(1).optional(),
    effort_flag: z.string().min(1).optional(),
    // Cómo traduce ESTE agente cada nivel a sus propios flags.
    permissions: z
      .object({
        write: z.string().min(1).optional(),
        full: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict(); // .strict() = un campo desconocido (p. ej. un typo) es error, no se ignora en silencio
export type Agent = z.infer<typeof AgentSchema>;

// Un rol apunta a un agente y, opcionalmente, a un modelo y a un esfuerzo.
export const RoleSchema = z
  .object({
    agent: z.string().min(1),
    model: z.string().min(1).optional(),
    effort: z.enum(EFFORT_LEVELS).optional(),
  })
  .strict();
export type Role = z.infer<typeof RoleSchema>;

// En los archivos, cada rol es opcional: solo escribes los que quieres cambiar.
const PartialRolesSchema = z
  .object({
    planner: RoleSchema.optional(),
    spec_writer: RoleSchema.optional(),
    coder: RoleSchema.optional(),
    reviewer: RoleSchema.optional(),
  })
  .strict();

// Quién usa nexa en esta máquina. Es de cada persona, por eso solo va en la config personal.
//   dev      programa: la entrevista puede hablar de código y task open prepara el worktree
//   product  no programa (PM, producto): entrevista sin tecnicismos; task open crea el issue y la rama
//            con la spec, sin worktree, y quien programa lo corre después con task run
export const PROFILES = ["dev", "product"] as const;
export type Profile = (typeof PROFILES)[number];

// ~/.config/nexa/config.yml — datos de TU máquina.
export const GlobalConfigSchema = z
  .object({
    profile: z.enum(PROFILES).optional(),
    // commander (gestor de proyectos con servidor MCP): la URL lleva tu llave, por eso solo va aquí.
    commander: z.object({ url: z.string().url("la URL del servidor MCP de commander") }).strict().optional(),
    agents: z.record(z.string(), AgentSchema.partial()).optional(),
    roles: PartialRolesSchema.optional(),
  })
  .strict();
export type GlobalConfig = z.infer<typeof GlobalConfigSchema>;

// .nexa.yml — datos de ESTE proyecto (se versiona en git: nunca secretos aquí).
export const ProjectConfigSchema = z
  .object({
    // El perfil es de cada persona: en el proyecto lo heredaría todo el equipo.
    profile: z
      .never({ errorMap: () => ({ message: "el perfil es de cada persona: va en tu config personal (~/.config/nexa/config.yml), no en .nexa.yml" }) })
      .optional(),
    base_branch: z.string().min(1).optional(),
    // commander: si está, task open crea una tarea en este proyecto de commander. Sin esto, nada.
    commander: z
      .object({
        project: z.union([z.number().int().positive(), z.string().min(1)]),
        board: z.union([z.number().int().positive(), z.string().min(1)]).optional(),
        assignee: z.union([z.number().int().positive(), z.string().min(1)]).optional(),
        url: z
          .never({ errorMap: () => ({ message: "la URL de commander lleva tu llave: va en tu config personal (~/.config/nexa/config.yml), no en .nexa.yml" }) })
          .optional(),
      })
      .strict()
      .optional(),
    // Dónde viven los issues y los PRs. Si falta, nexa lo deduce del remoto origin.
    forge: z.enum(["github", "gitlab"]).optional(),
    // La imagen donde corren los comandos con {docker} (ver project/docker-run.ts). Los valores van a
    // un comando de terminal: solo caracteres de nombres de imagen, rutas y redes.
    docker: z
      .object({
        image: z.string().regex(/^[\w][\w.\-/:@]*$/, "un nombre de imagen, como mi-app:1.0"),
        workdir: z.string().regex(/^\/[\w.\-/]*$/, "una ruta absoluta dentro de la imagen, como /var/www"),
        network: z.string().regex(/^[\w][\w.\-]*$/, "un nombre de red de Docker").optional(),
        entrypoint: z.boolean().optional(),
        // Los servicios de Docker Compose con los que hablan las pruebas: cada task usa su copia.
        services: z.array(z.string().regex(/^[\w][\w.\-]*$/, "un nombre de servicio de Docker Compose")).min(1).optional(),
        // Las bases que nexa crea en cada copia. Solo letras, números y _: van a un comando de la base.
        databases: z.array(z.string().regex(/^\w+$/, "un nombre de base de datos: letras, números y _")).optional(),
      })
      .strict()
      .optional(),
    commands: z
      .object({
        setup: z.string().min(1).optional(),
        build: z.string().min(1).optional(),
        lint: z.string().min(1).optional(),
        test: z.string().min(1).optional(),
        // Pruebas de navegador (opcional): abren la app en un navegador real y comprueban la página.
        e2e: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    roles: PartialRolesSchema.optional(),
    limits: z
      .object({
        coder_minutes: z.number().int().min(1).max(240).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

// La configuración final, ya combinada: aquí todo rol existe y todo agente está completo.
export interface ResolvedConfig {
  profile: Profile;
  agents: Record<string, Agent>;
  roles: Record<RoleName, Role>;
  base_branch: string;
  // Solo si el proyecto lo pide; url sale de la config personal (puede faltar).
  commander?: { project: number | string; board?: number | string; assignee?: number | string; url?: string };
  forge?: "github" | "gitlab";
  docker?: { image: string; workdir: string; network?: string; entrypoint?: boolean; services?: string[]; databases?: string[] };
  commands: { setup?: string; build?: string; lint?: string; test?: string; e2e?: string };
  limits: { coder_minutes: number };
  sources: { global: string | null; project: string | null };
}
