import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSpec } from "../spec/parse.js";
import type { McpClient } from "./mcp.js";
import { createCommanderTask, createdTask, openCommanderTask, taskArguments } from "./task.js";

const spec = parseSpec(readFileSync(new URL("../../examples/spec-marcador.md", import.meta.url), "utf8"));
const ISSUE = "https://gitlab.example.test/grupo/app/-/issues/12";

describe("taskArguments", () => {
  it("arma la tarea con las partes de la spec", () => {
    const args = taskArguments(spec, { project: 12 }, ISSUE);
    expect(args.titulo).toBe(spec.title);
    expect(args.proyecto_id).toBe(12);
    expect(args.descripcion).toMatch(/\n\nIssue: https:\/\/gitlab\.example\.test\/grupo\/app\/-\/issues\/12$/);
    expect(String(args.alcance)).toContain("Fuera de alcance:\n");
    expect(String(args.criterio_aceptacion)).toMatch(/^CA-1 — .+\n- Dado .+\n- Cuando .+\n- Entonces .+/);
    expect(String(args.criterio_aceptacion).split("\n\n")).toHaveLength(spec.criteria.length);
    // Sin tablero ni responsable en la config, no los manda: commander usa los suyos.
    expect(args).not.toHaveProperty("tablero_id");
    expect(args).not.toHaveProperty("asignado_user_id");
  });

  it("un ID va como ID; un texto, como UUID o nombre", () => {
    const byId = taskArguments(spec, { project: "12", board: 5, assignee: 34 }, ISSUE);
    expect(byId).toMatchObject({ proyecto_id: 12, tablero_id: 5, asignado_user_id: 34 });
    const byName = taskArguments(spec, { project: "0f6c2d1e-1111-4a2b-9c3d-123456789abc", board: "Principal", assignee: "Ana" }, ISSUE);
    expect(byName).toMatchObject({ proyecto_uuid: "0f6c2d1e-1111-4a2b-9c3d-123456789abc", tablero: "Principal", asignado_a: "Ana" });
  });
});

describe("createdTask", () => {
  it("encuentra el ID y el link, suelto o dentro de tarea/data", () => {
    expect(createdTask({ tarea: { id: 3801, url_web: "https://c.test/t" } })).toEqual({ id: 3801, url: "https://c.test/t" });
    expect(createdTask({ data: { id: "abc" } })).toEqual({ id: "abc", url: undefined });
    expect(createdTask({ id: 5, url: "https://c.test/5" })).toEqual({ id: 5, url: "https://c.test/5" });
    expect(createdTask("Tarea creada")).toBeNull();
    expect(createdTask({ mensaje: "ok" })).toBeNull();
  });
});

// Un commander de mentira que anota las llamadas.
function fakeClient(replies: Record<string, unknown | Error>): McpClient & { calls: [string, Record<string, unknown>][] } {
  const calls: [string, Record<string, unknown>][] = [];
  return {
    calls,
    async call(tool, args) {
      calls.push([tool, args]);
      const r = replies[tool];
      if (r instanceof Error) throw r;
      return r;
    },
  };
}

describe("createCommanderTask", () => {
  it("crea la tarea y le vincula la rama del task", async () => {
    const client = fakeClient({ "create-proyecto-tarea-tool": { tarea: { id: 3801 } }, "update-proyecto-tarea-estado-tool": { ok: true } });
    const r = await createCommanderTask(client, { project: 12, assignee: 34 }, spec, ISSUE, "task/12-marcador");
    expect(r).toEqual({ task: { id: 3801, url: undefined } });
    expect(client.calls[0][1]).toMatchObject({ proyecto_id: 12, asignado_user_id: 34 });
    expect(client.calls[1]).toEqual(["update-proyecto-tarea-estado-tool", { tarea_id: 3801, git_branch: "task/12-marcador" }]);
  });

  it("si solo falla vincular la rama, la tarea cuenta y avisa", async () => {
    const client = fakeClient({ "create-proyecto-tarea-tool": { id: 9 }, "update-proyecto-tarea-estado-tool": new Error("sin permiso") });
    const r = await createCommanderTask(client, { project: 12 }, spec, ISSUE, "task/1-x");
    expect(r.task).toEqual({ id: 9, url: undefined });
    expect(r.warning).toContain("no pude vincular la rama task/1-x a la tarea: sin permiso");
  });
});

describe("openCommanderTask", () => {
  it("sin la URL en tu config, avisa y no intenta nada", async () => {
    const lines: string[] = [];
    expect(await openCommanderTask({ project: 12 }, spec, ISSUE, "task/1-x", "9.9.9", (l) => lines.push(l))).toBeNull();
    expect(lines.join("\n")).toContain("tu config personal no tiene commander.url");
  });

  it("si commander no responde, el task sigue: avisa y no lanza", async () => {
    const lines: string[] = [];
    const note = await openCommanderTask({ project: 12, url: "http://127.0.0.1:1/llave/mcp" }, spec, ISSUE, "task/1-x", "9.9.9", (l) => lines.push(l));
    expect(note).toBeNull();
    expect(lines.join("\n")).toContain("No pude crear la tarea en commander");
    expect(lines.join("\n")).toContain("El task quedó abierto");
    expect(lines.join("\n")).not.toContain("llave");
  });
});
