// Piezas puras de `nexa task clean`: qué task se limpia y por qué. No ejecutan nada.
//
// Limpiar un task es quitar su worktree, su rama local y su rama en GitHub.
// El trabajo ya está a salvo cuando su PR se unió; en cualquier otro caso se pierde algo, así que
// esos solo se limpian si los pides por número, y nunca si hay algo que no está en GitHub.

import { parseTaskBranch } from "./checks.js";

export interface TaskPr {
  number: number;
  state: "OPEN" | "MERGED" | "CLOSED";
  headSha: string; // el último commit del PR
  url?: string;
}

export interface TaskState {
  branch: string; // task/1-inertia
  number: number;
  slug: string;
  worktree: string | null; // el worktree, si existe
  dirty: boolean; // el worktree tiene cambios sin commit
  localSha: string | null; // la rama local, si existe
  remote: boolean; // la rama existe en GitHub
  pr: TaskPr | null;
}

export interface CleanDecision {
  clean: boolean;
  status: string; // "PR #2 unido"
  reason?: string; // por qué se queda
}

// label: como le dice la forja ("PR" en GitHub, "MR" en GitLab).
export function decideClean(t: TaskState, explicit: boolean, label = "PR"): CleanDecision {
  const status = !t.pr
    ? `sin ${label}`
    : t.pr.state === "MERGED"
      ? `${label} #${t.pr.number} unido`
      : t.pr.state === "OPEN"
        ? `${label} #${t.pr.number} abierto`
        : `${label} #${t.pr.number} cerrado sin unir`;

  // Lo que nunca se borra: algo que solo existe en tu máquina, o un PR que sigue vivo.
  if (t.pr?.state === "OPEN") return { clean: false, status, reason: `el ${label} sigue abierto: únelo o ciérralo primero` };
  if (t.dirty) return { clean: false, status, reason: "el worktree tiene cambios sin commit" };
  if (t.pr && t.localSha && t.localSha !== t.pr.headSha) {
    return { clean: false, status, reason: `la rama local tiene commits que no están en el ${label}` };
  }

  if (t.pr?.state === "MERGED") return { clean: true, status };
  // Cerrado sin unir o sin PR: el trabajo se pierde. Solo si lo pides por número.
  if (explicit) return { clean: true, status };
  return { clean: false, status, reason: `si ya no lo quieres: nexa task clean ${t.number}` };
}

// De `git worktree list --porcelain`: la carpeta principal (la primera) y el worktree de cada rama.
export function parseWorktrees(porcelain: string): { main: string | null; byBranch: Map<string, string> } {
  const byBranch = new Map<string, string>();
  let main: string | null = null;
  for (const block of porcelain.split(/\n\s*\n/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (!path) continue;
    if (main === null) main = path;
    const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
    if (branch) byBranch.set(branch, path);
  }
  return { main, byBranch };
}

// De varios PRs de la misma rama, el que manda: el abierto, si no el unido, si no el más nuevo.
export function pickPr(prs: TaskPr[]): TaskPr | null {
  if (!prs.length) return null;
  return (
    prs.find((p) => p.state === "OPEN") ??
    prs.find((p) => p.state === "MERGED") ??
    [...prs].sort((a, b) => b.number - a.number)[0]
  );
}

// Las ramas de task (locales y de GitHub), sin repetir, en orden de número.
export function taskBranches(names: string[]): { branch: string; number: number; slug: string }[] {
  const seen = new Map<string, { branch: string; number: number; slug: string }>();
  for (const n of names) {
    const b = n.trim().replace(/^origin\//, "");
    const t = parseTaskBranch(b);
    if (t && !seen.has(b)) seen.set(b, { branch: b, ...t });
  }
  return [...seen.values()].sort((a, b) => a.number - b.number);
}
