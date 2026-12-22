import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { connectMcp, parseReply } from "./mcp.js";

// Un servidor MCP de mentira: contesta initialize, acepta la notificación y responde tools/call
// según la herramienta: JSON, eventos (SSE) o un error de la herramienta.
interface Seen {
  method: string;
  session: string | undefined;
  args?: unknown;
}

let server: Server | null = null;

async function fakeServer(opts: { status?: number } = {}): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  server = createServer(async (req: IncomingMessage, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const msg = JSON.parse(raw) as { id?: number; method: string; params?: { name?: string; arguments?: unknown } };
    seen.push({ method: msg.method, session: req.headers["mcp-session-id"] as string | undefined, args: msg.params?.arguments });
    if (opts.status) {
      res.writeHead(opts.status).end();
      return;
    }
    if (msg.method === "initialize") {
      res.writeHead(200, { "Content-Type": "application/json", "Mcp-Session-Id": "sesion-1" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", serverInfo: { name: "falso" } } }));
      return;
    }
    if (!msg.id) {
      res.writeHead(202).end();
      return;
    }
    const tool = msg.params?.name;
    const content = (text: string) => ({ content: [{ type: "text", text }] });
    if (tool === "json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: content(JSON.stringify({ tarea: { id: 7 } })) }));
    } else if (tool === "sse") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: content('{"ok":true}') })}\n\n`);
    } else if (tool === "texto") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: content("listo") }));
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { ...content("No tienes permiso en ese proyecto"), isError: true } }));
    }
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const port = (server!.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/llave-secreta/mcp`, seen };
}

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

describe("connectMcp", () => {
  it("se presenta, guarda la sesión y llama herramientas con JSON o con eventos", async () => {
    const { url, seen } = await fakeServer();
    const client = await connectMcp(url, "9.9.9");
    expect(await client.call("json", { a: 1 })).toEqual({ tarea: { id: 7 } });
    expect(await client.call("sse", {})).toEqual({ ok: true });
    expect(await client.call("texto", {})).toBe("listo");
    expect(seen.map((s) => s.method)).toEqual(["initialize", "notifications/initialized", "tools/call", "tools/call", "tools/call"]);
    expect(seen[0].session).toBeUndefined();
    expect(seen.slice(1).every((s) => s.session === "sesion-1")).toBe(true);
    expect(seen[2].args).toEqual({ a: 1 });
  });

  it("un error de la herramienta llega con su mensaje", async () => {
    const { url } = await fakeServer();
    const client = await connectMcp(url, "9.9.9");
    await expect(client.call("otra", {})).rejects.toThrow("No tienes permiso en ese proyecto");
  });

  it("una llave vencida o un servidor caído no muestran la URL (lleva la llave)", async () => {
    const { url } = await fakeServer({ status: 401 });
    const denied = await connectMcp(url, "9.9.9").catch((e: Error) => e);
    expect(denied.message).toContain("respondió 401 (¿la llave de la URL sigue vigente?)");
    expect(denied.message).not.toContain("llave-secreta");

    const down = await connectMcp("http://127.0.0.1:1/llave-secreta/mcp", "9.9.9").catch((e: Error) => e);
    expect(down.message).toContain("no pude conectar con el servidor");
    expect(down.message).not.toContain("llave-secreta");
  });
});

describe("parseReply", () => {
  it("de los eventos toma el que trae la respuesta", () => {
    const sse = 'data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\ndata: {"jsonrpc":"2.0","id":2,"result":{"x":1}}\n';
    expect(parseReply(sse, "text/event-stream").result).toEqual({ x: 1 });
  });
  it("si no entiende la respuesta, lo dice", () => {
    expect(() => parseReply("<html>", "text/html")).toThrow("algo que no entiendo");
  });
});
