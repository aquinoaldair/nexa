// Scripts del proyecto con la red de Docker escrita a mano.
//
// Un script que lanza sus propios contenedores (como unas pruebas de navegador) suele decir en qué
// red: `docker run --network tienda_default …`. Esa es la red de tus contenedores de desarrollo: en
// un task, el script usaría tu base de desarrollo y no la copia del task, y dos tasks se la pisarían
// sin que nadie se entere. Aquí se encuentran esas líneas y se cambian por
// "${NEXA_DOCKER_NETWORK:-tienda_default}": en un task, la red de su copia; corrido a mano, la de siempre.
//
// Solo se cambia lo que se puede cambiar con seguridad: scripts de shell (.sh) y scripts de
// package.json, que npm corre con sh. Lo demás (un Makefile, donde $ se escribe $$) solo se muestra.

import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { ComposeConfig } from "./docker-tests.js";

export const NETWORK_VAR = "NEXA_DOCKER_NETWORK";

// Las redes de compose donde viven los servicios que se copian: las que usaría un script para hablar
// con ellos. Con el nombre real que les da Docker (tienda_default).
export function copiedNetworks(compose: ComposeConfig, services: string[]): string[] {
  const names = new Set<string>();
  for (const s of services) {
    for (const key of Object.keys(compose.services[s]?.networks ?? { default: null })) {
      names.add(compose.networks?.[key]?.name ?? `${compose.name}_${key}`);
    }
  }
  return [...names];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface LineChange {
  before: string;
  after: string;
}

// Una línea de shell con cada red cambiada por la variable, o lo que no se pudo cambiar.
function rewriteLine(line: string, names: string[]): { line: string; manual: boolean } {
  if (/^\s*#/.test(line)) return { line, manual: false };
  const hits: { at: number; name: string }[] = [];
  for (const name of names) {
    for (const m of line.matchAll(new RegExp(`(?<![\\w.\\-])${escape(name)}(?![\\w.\\-])`, "g"))) {
      hits.push({ at: m.index, name });
    }
  }
  let manual = false;
  // De derecha a izquierda, para que cada cambio no mueva las posiciones de los que faltan.
  for (const { at, name } of hits.sort((a, b) => b.at - a.at)) {
    if (line.slice(0, at).endsWith(`${NETWORK_VAR}:-`)) continue; // ya está cambiada
    const quote = quoteAt(line, at);
    if (quote === "comment") continue;
    const end = at + name.length;
    const wanted = `\${${NETWORK_VAR}:-${name}}`;
    if (quote === "double") {
      line = line.slice(0, at) + wanted + line.slice(end);
    } else if (quote === "none") {
      line = `${line.slice(0, at)}"${wanted}"${line.slice(end)}`;
    } else if (quote === "single-alone" && line[end] === "'") {
      line = `${line.slice(0, at - 1)}"${wanted}"${line.slice(end + 1)}`;
    } else {
      manual = true; // dentro de comillas simples con más texto (sh -c '…'): no se expandiría
    }
  }
  return { line, manual };
}

// En qué comillas cae una posición de la línea: sin comillas, dobles, simples (justo abiertas antes de
// ella o con más texto) o dentro de un comentario.
function quoteAt(line: string, at: number): "none" | "double" | "single-alone" | "single" | "comment" {
  let state: "none" | "double" | "single" = "none";
  let openedAt = -1;
  for (let i = 0; i < at; i++) {
    const c = line[i];
    if (state === "single") {
      if (c === "'") state = "none";
    } else if (c === "\\") {
      i++;
    } else if (c === '"') {
      state = state === "double" ? "none" : "double";
    } else if (state === "none" && c === "'") {
      state = "single";
      openedAt = i;
    } else if (state === "none" && c === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return "comment";
    }
  }
  if (state === "single") return openedAt === at - 1 ? "single-alone" : "single";
  return state;
}

// Todo un texto de shell: el texto nuevo, las líneas que cambian y las que hay que cambiar a mano.
export function rewriteShell(text: string, names: string[]): { text: string; changes: LineChange[]; manual: string[] } {
  const changes: LineChange[] = [];
  const manual: string[] = [];
  const lines = text.split("\n").map((before) => {
    const r = rewriteLine(before, names);
    if (r.manual) manual.push(before.trim());
    else if (r.line !== before) changes.push({ before: before.trim(), after: r.line.trim() });
    return r.manual ? before : r.line;
  });
  return { text: lines.join("\n"), changes, manual };
}

// --- Qué archivos corren los comandos ---

type Target = { kind: "sh"; file: string } | { kind: "npm"; script: string } | { kind: "make" };

function packageScripts(root: string): Record<string, string> {
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> };
    return pkg.scripts ?? {};
  } catch {
    return {};
  }
}

// Los scripts que corre un comando: los .sh que nombra, los de package.json (npm run x, también
// los que esos corren a su vez) y el Makefile (make x).
export function targetsOf(root: string, commands: string[]): Target[] {
  const scripts = packageScripts(root);
  const found = new Map<string, Target>();
  const visit = (cmd: string, depth: number) => {
    if (depth > 5) return;
    for (const m of cmd.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?([\w:.\-]+)/g)) {
      const script = m[1];
      if (typeof scripts[script] !== "string" || found.has(`npm:${script}`)) continue;
      found.set(`npm:${script}`, { kind: "npm", script });
      visit(scripts[script], depth + 1);
    }
    for (const m of cmd.matchAll(/(?:^|[\s'"=;&|(])((?:\.\/)?[\w./\-]+\.(?:sh|bash))(?![\w.\-])/g)) {
      const abs = resolve(root, m[1]);
      if (!abs.startsWith(root + sep) || !existsSync(abs)) continue;
      const file = relative(root, abs);
      found.set(`sh:${file}`, { kind: "sh", file });
    }
    if (/(?:^|[\s;&|(])make(?:\s|$)/.test(cmd) && existsSync(join(root, "Makefile"))) found.set("make", { kind: "make" });
  };
  for (const c of commands) visit(c, 0);
  return [...found.values()];
}

// --- Lo que init muestra y cambia ---

export interface NetworkFix {
  file: string; // relativo a la raíz: "scripts/e2e.sh"
  changes: LineChange[]; // lo que nexa cambia solo
  manual: string[]; // líneas con la red que no se pueden cambiar con seguridad
  text?: string; // el archivo completo con los cambios (si hay cambios)
}

// Los archivos que corren los comandos y usan a mano alguna de esas redes.
export function findNetworkFixes(root: string, commands: string[], names: string[]): NetworkFix[] {
  if (!names.length) return [];
  const fixes: NetworkFix[] = [];
  const pkgFix: NetworkFix = { file: "package.json", changes: [], manual: [] };
  let pkgText = existsSync(join(root, "package.json")) ? readFileSync(join(root, "package.json"), "utf8") : "";
  const scripts = packageScripts(root);
  for (const t of targetsOf(root, commands)) {
    if (t.kind === "sh") {
      const r = rewriteShell(readFileSync(join(root, t.file), "utf8"), names);
      if (r.changes.length || r.manual.length) {
        fixes.push({ file: t.file, changes: r.changes, manual: r.manual, ...(r.changes.length ? { text: r.text } : {}) });
      }
    } else if (t.kind === "npm") {
      const value = scripts[t.script];
      const r = rewriteShell(value, names);
      const old = JSON.stringify(value);
      const line = (v: string) => `"${t.script}": ${JSON.stringify(v)}`;
      // Se cambia el texto tal cual está en el archivo, para no reformatear package.json.
      if (r.changes.length && pkgText.split(old).length === 2) {
        pkgText = pkgText.replace(old, () => JSON.stringify(r.text));
        pkgFix.changes.push({ before: line(value), after: line(r.text) });
      } else if (r.changes.length || r.manual.length) {
        pkgFix.manual.push(line(value));
      }
    } else {
      const manual = readFileSync(join(root, "Makefile"), "utf8")
        .split("\n")
        .filter((l) => rewriteLine(l, names).line !== l || rewriteLine(l, names).manual)
        .map((l) => l.trim());
      if (manual.length) fixes.push({ file: "Makefile", changes: [], manual });
    }
  }
  if (pkgFix.changes.length || pkgFix.manual.length) {
    fixes.push({ ...pkgFix, ...(pkgFix.changes.length ? { text: pkgText } : {}) });
  }
  return fixes;
}
