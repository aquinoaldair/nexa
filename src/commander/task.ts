// La tarea de commander que nexa crea al abrir un task, en los proyectos que lo piden (commander: en
// .nexa.yml). La llave vive en la config personal (commander.url): nunca en el repo.
//
//   título                  el de la spec
//   descripción             "Problema" y el link al issue
//   alcance                 "Qué debe hacer" y "Fuera de alcance"
//   criterio de aceptación  los criterios CA-1, CA-2…
//
// Después vincula la rama del task a la tarea. Si commander falla, el task ya está abierto (issue y
// rama existen): nexa solo avisa. Nada de esto usa IA.
//
// Luego la mueve de columna:
//   task run empieza                     → En progreso
//   se abre o se actualiza el PR         → Revisión (con el link del PR al abrirlo)
//   task clean de un task con el PR unido → Hecho
// Para encontrarla lee el número de la línea "📋 Tarea en commander" del issue (así funciona aunque
// el task lo haya abierto otra persona) y confirma en commander que su rama sea la del task.

import type { Forge } from "../forge/types.js";
import { normalizeHeading, type ParsedSpec } from "../spec/parse.js";
import { nexaVersion } from "../tasks/history.js";
import { connectMcp, type McpClient } from "./mcp.js";

export interface CommanderProject {
  project: number | string; // ID o UUID del proyecto en commander
  board?: number | string; // ID o nombre del tablero, si el proyecto tiene más de uno
  assignee?: number | string; // ID o nombre de quien la programa; sin esto, commander se la asigna al dueño de la llave
}

export interface CreatedTask {
  id: number | string;
  url?: string;
}

const CREATE = "create-proyecto-tarea-tool";
const UPDATE = "update-proyecto-tarea-estado-tool";

// Un número (12) o un texto que solo tiene dígitos ("12") van como ID; cualquier otro texto, como nombre o UUID.
function asId(v: number | string): number | null {
  if (typeof v === "number") return v;
  return /^\d+$/.test(v.trim()) ? Number(v) : null;
}

// Los argumentos de create-proyecto-tarea-tool, a partir de la spec. Lógica pura.
export function taskArguments(spec: ParsedSpec, where: CommanderProject, issueUrl: string): Record<string, unknown> {
  const section = (heading: string) => spec.sections.find((s) => s.key === normalizeHeading(heading))?.body.trim() ?? "";
  const outOfScope = section("Fuera de alcance");
  const args: Record<string, unknown> = {
    titulo: spec.title ?? "Task de nexa",
    descripcion: [section("Problema"), `Issue: ${issueUrl}`].filter(Boolean).join("\n\n"),
    alcance: [section("Qué debe hacer"), outOfScope && `Fuera de alcance:\n${outOfScope}`].filter(Boolean).join("\n\n"),
    criterio_aceptacion: spec.criteria
      .map((c) => [`${c.id ? `${c.id} — ` : ""}${c.title}`, `- Dado ${c.dado ?? ""}`, `- Cuando ${c.cuando ?? ""}`, `- Entonces ${c.entonces ?? ""}`].join("\n"))
      .join("\n\n"),
  };
  const project = asId(where.project);
  if (project !== null) args.proyecto_id = project;
  else args.proyecto_uuid = where.project;
  if (where.board !== undefined) {
    const board = asId(where.board);
    if (board !== null) args.tablero_id = board;
    else args.tablero = where.board;
  }
  if (where.assignee !== undefined) {
    const person = asId(where.assignee);
    if (person !== null) args.asignado_user_id = person;
    else args.asignado_a = where.assignee;
  }
  return args;
}

// El ID y el link de la tarea, de la respuesta de commander. Acepta la tarea suelta o dentro de "tarea" o "data".
export function createdTask(reply: unknown): CreatedTask | null {
  if (!reply || typeof reply !== "object") return null;
  const r = reply as Record<string, unknown>;
  for (const candidate of [r.tarea, r.data, r]) {
    if (!candidate || typeof candidate !== "object") continue;
    const t = candidate as Record<string, unknown>;
    const id = t.id ?? t.tarea_id;
    if (typeof id === "number" || (typeof id === "string" && id !== "")) {
      const url = t.url_web ?? t.url;
      return { id, url: typeof url === "string" ? url : undefined };
    }
  }
  return null;
}

// Crea la tarea y le vincula la rama. Lanza si no se pudo crear; si solo falla vincular la rama, lo dice en `warning`.
export async function createCommanderTask(
  client: McpClient,
  where: CommanderProject,
  spec: ParsedSpec,
  issueUrl: string,
  branch: string,
): Promise<{ task: CreatedTask | null; warning?: string }> {
  const task = createdTask(await client.call(CREATE, taskArguments(spec, where, issueUrl)));
  if (!task) return { task: null, warning: "commander creó la tarea, pero no me dijo su número: vincula la rama a mano" };
  try {
    await client.call(UPDATE, { tarea_id: task.id, git_branch: branch });
    return { task };
  } catch (e) {
    return { task, warning: `no pude vincular la rama ${branch} a la tarea: ${(e as Error).message}` };
  }
}

// Lo que corre task open: conecta, crea y cuenta qué pasó. Nunca lanza.
// Devuelve la línea para el issue, o null si no hubo tarea.
export async function openCommanderTask(
  settings: CommanderProject & { url?: string },
  spec: ParsedSpec,
  issueUrl: string,
  branch: string,
  clientVersion: string,
  log: (line: string) => void = console.log,
): Promise<string | null> {
  if (!settings.url) {
    log("  ⚠ Este proyecto crea tareas en commander, pero tu config personal no tiene commander.url: no creé la tarea.");
    return null;
  }
  try {
    const client = await connectMcp(settings.url, clientVersion);
    const { task, warning } = await createCommanderTask(client, settings, spec, issueUrl, branch);
    if (task) log(`  ✓ Tarea en commander: #${task.id}${task.url ? ` · ${task.url}` : ""}`);
    if (warning) log(`  ⚠ ${warning}`);
    if (!task) return null;
    return `📋 Tarea en commander: ${task.url ? `[#${task.id}](${task.url})` : `#${task.id}`}`;
  } catch (e) {
    log(`  ⚠ No pude crear la tarea en commander: ${(e as Error).message}`);
    log("    El task quedó abierto (issue y rama). Crea la tarea a mano en commander.");
    return null;
  }
}

// ---------- Mover la tarea de columna ----------

export type CommanderState = "EN_PROGRESO" | "REVISION" | "HECHO";
const STATE_LABEL: Record<CommanderState, string> = { EN_PROGRESO: "En progreso", REVISION: "Revisión", HECHO: "Hecho" };
const DETAIL = "get-proyecto-tarea-detalle-tool";

// El número de la tarea, de la línea que task open agrega al issue: "📋 Tarea en commander: [#9104](…)".
export function commanderTaskId(issueBody: string): number | null {
  const m = /Tarea en commander:\s*\[?#(\d+)/.exec(issueBody);
  return m ? Number(m[1]) : null;
}

// Mueve una tarea ya identificada. Antes confirma que su rama sea la del task: si alguien editó el
// issue y el número apunta a otra tarea, no la toca. Lanza si commander falla.
export async function moveTask(
  client: McpClient,
  id: number,
  branch: string,
  state: CommanderState,
  comment?: string,
): Promise<{ result: "moved" | "already" | "other-branch"; note?: string }> {
  const reply = (await client.call(DETAIL, { tarea_id: id })) as Record<string, unknown> | null;
  const task = (reply?.tarea ?? reply ?? {}) as { git_branch?: unknown; estado?: unknown };
  if (typeof task.git_branch === "string" && task.git_branch !== "" && task.git_branch !== branch) {
    return { result: "other-branch", note: `La tarea #${id} de commander es de otra rama (${task.git_branch}): no la moví.` };
  }
  const current = typeof task.estado === "string" ? task.estado.toUpperCase().replace(/\s+/g, "_") : "";
  if (current === state && !comment) return { result: "already", note: `Tarea en commander #${id}: ya estaba en ${STATE_LABEL[state]}` };
  await client.call(UPDATE, { tarea_id: id, estado: state, ...(comment ? { comentario: comment } : {}) });
  return { result: "moved" };
}

// Lo que corren task run, la entrega del PR y task clean. Nunca lanza: si algo falla, solo avisa.
export async function moveCommanderTask(
  settings: (CommanderProject & { url?: string }) | undefined,
  forge: Forge,
  issue: number,
  branch: string,
  state: CommanderState,
  comment?: string,
  log: (line: string) => void = console.log,
  clientVersion: string = nexaVersion(),
): Promise<void> {
  if (!settings) return;
  const label = STATE_LABEL[state];
  if (!settings.url) {
    log(`  ⚠ No moví la tarea de commander a ${label}: tu config personal no tiene commander.url.`);
    return;
  }
  const body = forge.issueBody(issue);
  const id = body === null ? null : commanderTaskId(body);
  if (id === null) {
    const why = body === null ? `no pude leer el issue #${issue}` : `el issue #${issue} no tiene la línea de su tarea en commander`;
    log(`  ⚠ No moví la tarea de commander a ${label}: ${why}.`);
    return;
  }
  try {
    const client = await connectMcp(settings.url, clientVersion);
    const { result, note } = await moveTask(client, id, branch, state, comment);
    log(result === "moved" ? `  ✓ Tarea en commander #${id} → ${label}` : result === "already" ? `  ✓ ${note}` : `  ⚠ ${note}`);
  } catch (e) {
    log(`  ⚠ No pude mover la tarea #${id} de commander a ${label}: ${(e as Error).message}`);
  }
}
