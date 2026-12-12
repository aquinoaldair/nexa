import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runTarget } from "./run.js";

// Un agente falso que lanza un proceso hijo de larga duración y anota su pid.
function fakeAgent(dir: string, sleepSelf: number): string {
  const script = join(dir, "agente.sh");
  writeFileSync(
    script,
    `#!/bin/bash\nsleep 300 &\necho $! > "${join(dir, "hijo.pid")}"\nsleep ${sleepSelf}\necho listo\n`,
  );
  chmodSync(script, 0o755);
  return script;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function waitDead(pid: number, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end && alive(pid)) await new Promise((r) => setTimeout(r, 50));
  return !alive(pid);
}

const target = (script: string) => ({
  agentName: "falso",
  agent: { interactive: `${script} {prompt}`, headless: `${script} {prompt}` },
});

describe("runTarget no deja procesos huérfanos", () => {
  it("al acabarse el tiempo, termina también a los hijos del agente", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nexa-run-"));
    const script = fakeAgent(dir, 300);
    await expect(runTarget(target(script), "hola", { mode: "headless", timeoutMs: 500 })).rejects.toThrow(/timeout/);
    const pid = Number(readFileSync(join(dir, "hijo.pid"), "utf8"));
    expect(await waitDead(pid)).toBe(true);
  });

  it("si el agente termina y deja algo corriendo, nexa lo limpia", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nexa-run-"));
    const script = fakeAgent(dir, 0);
    // El hijo hereda la salida del agente: sin limpiar, nexa esperaría los 300 s.
    const r = await runTarget(target(script), "hola", { mode: "headless", timeoutMs: 10_000 });
    expect(r.stdout).toContain("listo");
    expect(existsSync(join(dir, "hijo.pid"))).toBe(true);
    expect(await waitDead(Number(readFileSync(join(dir, "hijo.pid"), "utf8")))).toBe(true);
  });
});
