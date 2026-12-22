// Un cliente MCP mínimo por HTTP (Streamable HTTP): lo justo para llamar herramientas de un servidor
// remoto, como commander. Sin dependencias: initialize, notifications/initialized y tools/call.
//
// La URL puede llevar una llave (commander la pone en la ruta): nunca aparece en los mensajes de error.

export class McpError extends Error {}

export interface McpClient {
  // Llama una herramienta y devuelve su respuesta: el JSON que trae, o el texto si no es JSON.
  call(tool: string, args: Record<string, unknown>): Promise<unknown>;
}

const PROTOCOL = "2025-06-18";
const TIMEOUT_MS = 30_000;

interface Reply {
  result?: { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean; [k: string]: unknown };
  error?: { message?: string };
}

export async function connectMcp(url: string, clientVersion: string): Promise<McpClient> {
  let session: string | null = null;
  let nextId = 1;

  async function post(body: object, expectReply: boolean): Promise<Reply | null> {
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    if (session) headers["Mcp-Session-Id"] = session;
    let res: Response;
    try {
      res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      const why = (e as Error).name === "TimeoutError" ? `tardó más de ${TIMEOUT_MS / 1000} s` : "no responde";
      throw new McpError(`no pude conectar con el servidor (${why})`);
    }
    session = res.headers.get("mcp-session-id") ?? session;
    if (!res.ok) throw new McpError(`el servidor respondió ${res.status}${res.status === 401 || res.status === 403 ? " (¿la llave de la URL sigue vigente?)" : ""}`);
    if (!expectReply) return null;
    return parseReply(await res.text(), res.headers.get("content-type") ?? "");
  }

  async function request(method: string, params: object): Promise<Reply["result"]> {
    const reply = await post({ jsonrpc: "2.0", id: nextId++, method, params }, true);
    if (reply?.error) throw new McpError(reply.error.message ?? "el servidor devolvió un error");
    return reply?.result;
  }

  await request("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "nexa", version: clientVersion } });
  await post({ jsonrpc: "2.0", method: "notifications/initialized" }, false);

  return {
    async call(tool, args) {
      const result = await request("tools/call", { name: tool, arguments: args });
      const text = (result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
      if (result?.isError) throw new McpError(text.trim() || `${tool} falló`);
      if (result?.structuredContent !== undefined) return result.structuredContent;
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    },
  };
}

// La respuesta llega como JSON, o como eventos (SSE): entonces es el último "data:" que trae un JSON-RPC.
export function parseReply(text: string, contentType: string): Reply {
  try {
    if (!contentType.includes("text/event-stream")) return JSON.parse(text) as Reply;
    const events = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => JSON.parse(l.slice(5)) as Reply & { id?: unknown });
    const reply = events.reverse().find((e) => e.result !== undefined || e.error !== undefined);
    if (reply) return reply;
  } catch {
    // cae al error de abajo
  }
  throw new McpError("el servidor respondió algo que no entiendo");
}
