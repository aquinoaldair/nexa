// El candado de un task: una sola corrida de `nexa task run <n>` a la vez, por repo.
//
// Es un archivo en <repo>/.nexa/locks/task-<n>.json. Se crea completo y de un solo paso (link falla si ya
// existe), así dos procesos no lo pueden tomar a la vez. Si nexa murió sin soltarlo, se recupera solo:
// lo que cuenta es si el proceso sigue vivo, no qué tan viejo es el candado.

import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { NexaError } from "../errors.js";
import { tryRun } from "../exec.js";
import { NEXA_DIR } from "./drafts.js";

export interface LockOwner {
  id: string;
  pid: number;
  at: string; // cuándo empezó la corrida (ISO)
}

// ¿Sigue viva esa corrida? El sistema reusa los números de proceso: uno que arrancó después de que se
// tomó el candado es otro programa. Ante la duda, se considera viva.
export function ownerAlive(owner: LockOwner): boolean {
  try {
    process.kill(owner.pid, 0);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
  const started = Date.parse(tryRun("ps", ["-o", "lstart=", "-p", String(owner.pid)], { env: { LC_ALL: "C" } }) ?? "");
  return Number.isNaN(started) || started <= Date.parse(owner.at) + 5000;
}

function readOwner(file: string): LockOwner | null {
  try {
    const o = JSON.parse(readFileSync(file, "utf8")) as LockOwner;
    return Number.isInteger(o.pid) && o.pid > 0 && typeof o.id === "string" ? o : null;
  } catch {
    return null;
  }
}

// Toma el candado o lanza un error que dice quién lo tiene. Devuelve la función que lo suelta.
export function lockTask(mainRoot: string, number: number): () => void {
  const dir = join(mainRoot, NEXA_DIR, "locks");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `task-${number}.json`);
  const me: LockOwner = { id: randomUUID(), pid: process.pid, at: new Date().toISOString() };
  const mine = join(dir, `.${me.id}`);
  writeFileSync(mine, JSON.stringify(me));

  try {
    for (let tries = 0; tries < 5; tries++) {
      try {
        linkSync(mine, file);
        return () => {
          if (readOwner(file)?.id === me.id) rmSync(file, { force: true });
        };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      const owner = readOwner(file);
      if (owner && ownerAlive(owner)) throw busy(number, owner);
      discardAbandoned(file, join(dir, `.${me.id}-viejo`), owner);
    }
    throw new NexaError(`No pude apartar el task #${number}: otra corrida lo está tomando. Vuelve a intentar en un momento.`);
  } finally {
    rmSync(mine, { force: true });
  }
}

// Quita un candado abandonado. Si justo otro proceso ya lo había renovado, se le devuelve el suyo.
function discardAbandoned(file: string, aside: string, seen: LockOwner | null): void {
  try {
    renameSync(file, aside);
  } catch {
    return; // otro proceso ya lo quitó
  }
  const taken = readOwner(aside);
  if (taken && taken.id !== seen?.id) {
    try {
      linkSync(aside, file);
    } catch {
      // ya hay otro candado en su lugar
    }
  }
  rmSync(aside, { force: true });
}

function busy(number: number, owner: LockOwner): NexaError {
  const since = new Date(owner.at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  return new NexaError(
    `El task #${number} ya se está ejecutando desde las ${since} (proceso ${owner.pid}). No lancé otra corrida.\n` +
      `  Espera a que termine. Para ver el proceso: ps -p ${owner.pid} -o pid,etime,args`,
  );
}
