// De qué forja es un proyecto, leyendo la URL de su remoto origin. Lógica pura.

import type { ForgeKind } from "./types.js";

export interface Remote {
  host: string; // "github.com", "git.example.com"
  path: string; // "grupo/sub/proyecto", sin .git
}

// git@host:grupo/proyecto.git · ssh://git@host:22/grupo/proyecto.git · https://host/grupo/proyecto(.git)
export function parseRemote(url: string): Remote | null {
  const u = url.trim();
  const scp = /^[\w.-]+@([^:/]+):(?!\/)(.+?)(?:\.git)?\/?$/.exec(u);
  if (scp) return { host: scp[1]!.toLowerCase(), path: scp[2]! };
  const std = /^(?:ssh|https?|git):\/\/(?:[^@/]+@)?([^:/]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(u);
  if (std) return { host: std[1]!.toLowerCase(), path: std[2]! };
  return null;
}

// La forja que delata el nombre del host. Un GitLab propio con otro nombre (vcs.empresa.com) no se
// puede adivinar: entonces hay que decirlo en `forge:` de .nexa.yml.
export function forgeFromHost(host: string): ForgeKind | null {
  if (host === "github.com" || host.endsWith(".github.com")) return "github";
  if (/(^|[.-])gitlab([.-]|$)/.test(host)) return "gitlab";
  return null;
}
