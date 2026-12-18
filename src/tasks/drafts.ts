// Borradores: dónde vive un task mientras se planea, antes de abrirse como task en GitHub o GitLab (paso 6).
//   .nexa/drafts/<slug>/entrevista.md   el resumen de la plática
//   .nexa/drafts/<slug>/spec.md         la spec
// .nexa/ está dentro del proyecto (así los agentes con llave "write" pueden escribir ahí)
// pero ignorado por git (un borrador nunca se sube por accidente).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const NEXA_DIR = ".nexa";

// "Agregar el marcador en vivo!!" -> "agregar-el-marcador-en-vivo". Máximo 6 palabras.
export function slugify(text: string): string {
  const words = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita acentos
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, 6);
  return words.join("-");
}

export interface DraftPaths {
  slug: string;
  dir: string; // absoluta
  interview: string; // absoluta
  spec: string; // absoluta
  rel: { dir: string; interview: string; spec: string }; // relativas a la raíz del repo (para los prompts)
}

export function draftPaths(repoRoot: string, slug: string): DraftPaths {
  const relDir = join(NEXA_DIR, "drafts", slug);
  return {
    slug,
    dir: join(repoRoot, relDir),
    interview: join(repoRoot, relDir, "entrevista.md"),
    spec: join(repoRoot, relDir, "spec.md"),
    rel: { dir: relDir, interview: join(relDir, "entrevista.md"), spec: join(relDir, "spec.md") },
  };
}

// Agrega ".nexa/" al .gitignore del repo si todavía no está. Devuelve true si lo agregó.
export function ensureGitignored(repoRoot: string): boolean {
  const file = join(repoRoot, ".gitignore");
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  const already = current.split(/\r?\n/).some((l) => [".nexa", ".nexa/", "/.nexa", "/.nexa/"].includes(l.trim()));
  if (already) return false;
  const sep = current === "" || current.endsWith("\n") ? "" : "\n";
  writeFileSync(file, `${current}${sep}# borradores de nexa\n.nexa/\n`);
  return true;
}
