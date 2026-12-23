import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lockTask, ownerAlive } from "./lock.js";

describe("lockTask", () => {
  let root = "";
  let file = "";
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "nexa-lock-"));
    file = join(root, ".nexa/locks/task-7.json");
    mkdirSync(join(root, ".nexa/locks"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("uno a la vez por task; al soltarlo, se puede volver a tomar", () => {
    const unlock = lockTask(root, 7);
    expect(() => lockTask(root, 7)).toThrow(/task #7 ya se está ejecutando/);
    lockTask(root, 8)();
    unlock();
    expect(existsSync(file)).toBe(false);
    lockTask(root, 7)();
  });

  it("recupera el de un proceso que ya no existe, y uno ilegible", () => {
    const dead = spawnSync("true").pid;
    writeFileSync(file, JSON.stringify({ id: "x", pid: dead, at: new Date().toISOString() }));
    lockTask(root, 7)();
    writeFileSync(file, "{roto");
    lockTask(root, 7)();
    expect(existsSync(file)).toBe(false);
  });

  it("un candado viejo de un proceso vivo no se quita; uno con el número reusado, sí", () => {
    const now = Date.now();
    expect(ownerAlive({ id: "x", pid: process.pid, at: new Date(now).toISOString() })).toBe(true);
    expect(ownerAlive({ id: "x", pid: process.pid, at: new Date(now - 86_400_000).toISOString() })).toBe(false);
  });
});
