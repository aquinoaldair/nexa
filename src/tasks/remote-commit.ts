// Un commit sin worktree ni checkout: parte de un commit existente, le agrega archivos y devuelve su sha.
// Lo usa task open con `profile: product`: la spec llega a su rama sin preparar un worktree en la
// máquina de quien no programa. No toca tu carpeta ni tu índice: trabaja con un índice temporal.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../exec.js";

export interface FileToCommit {
  path: string; // dentro del repo, con "/"
  source: string; // el archivo de tu máquina con el contenido
}

export function commitFiles(root: string, parent: string, files: FileToCommit[], message: string[]): string {
  const tmp = mkdtempSync(join(tmpdir(), "nexa-index-"));
  const env = { GIT_INDEX_FILE: join(tmp, "index") };
  const git = (args: string[], withIndex = false) => run("git", args, { cwd: root, env: withIndex ? env : undefined });
  try {
    git(["read-tree", parent], true);
    for (const f of files) {
      const blob = git(["hash-object", "-w", "--", f.source]);
      git(["update-index", "--add", "--cacheinfo", `100644,${blob},${f.path}`], true);
    }
    const tree = git(["write-tree"], true);
    return git(["commit-tree", tree, "-p", parent, ...message.flatMap((m) => ["-m", m])]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
