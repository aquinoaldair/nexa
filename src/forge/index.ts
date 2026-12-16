// Elegir la forja del proyecto: la de `forge:` en .nexa.yml, o la que delata el remoto origin.

import { ConfigError } from "../errors.js";
import { run, tryRun } from "../exec.js";
import { github } from "./github.js";
import { gitlab } from "./gitlab.js";
import { forgeFromHost, parseRemote } from "./remote.js";
import type { Forge, ForgeKind } from "./types.js";

export type { Forge, ForgeKind, ForgePr } from "./types.js";

export function openForge(root: string, configured?: ForgeKind): Forge {
  const url = tryRun("git", ["remote", "get-url", "origin"], { cwd: root });
  if (!url) throw new ConfigError("Este repo no tiene remoto origin: nexa necesita GitHub o GitLab para los issues y los PRs.");
  const remote = parseRemote(url);
  if (!remote) throw new ConfigError(`No entiendo la URL del remoto origin: ${url}`);
  const kind = configured ?? forgeFromHost(remote.host);
  if (!kind) {
    throw new ConfigError(
      `No sé si ${remote.host} es GitHub o GitLab. Dilo en .nexa.yml:\n  forge: gitlab   # o github`,
    );
  }
  if (kind === "github") return github((args, input) => run("gh", args, { cwd: root, input }));
  return gitlab((args, input) => run("glab", args, { cwd: root, input }), remote);
}

// Como le dice la forja del proyecto a un PR ("PR" o "MR"), para los mensajes. Sin red: solo lee el
// remoto. Si no se puede saber, "PR".
export function prLabel(root: string, configured?: ForgeKind): string {
  try {
    return openForge(root, configured).pr;
  } catch {
    return "PR";
  }
}
