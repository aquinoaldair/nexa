// Piezas puras de `npm run release`: leer commits, calcular la versión nueva y escribir el CHANGELOG.
// No ejecutan nada (ni git ni npm): así se prueban con tests rápidos.
//
// SemVer: MAYOR.MENOR.PARCHE. El tipo de cada commit (Conventional Commits) decide qué número sube:
//   cambio que rompe (tipo! o "BREAKING CHANGE:")  → MAYOR
//   feat                                            → MENOR
//   fix o perf                                      → PARCHE
//   docs, test, chore, ...                          → nada (no hace falta una versión nueva)

export type Bump = "major" | "minor" | "patch";

export interface Commit {
  hash: string;
  type: string | null; // null = el mensaje no sigue Conventional Commits
  scope: string | null;
  breaking: boolean;
  description: string;
  details: string; // el cuerpo del commit, sin las firmas del final (Co-Authored-By...): el porqué del cambio
}

const HEADER = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/;

export function parseCommit(hash: string, subject: string, body = ""): Commit {
  const m = HEADER.exec(subject.trim());
  const details = commitDetails(body);
  if (!m) return { hash, type: null, scope: null, breaking: false, description: subject.trim(), details };
  return {
    hash,
    details,
    type: m[1].toLowerCase(),
    scope: m[2] ?? null,
    breaking: m[3] === "!" || /^BREAKING[ -]CHANGE:/m.test(body),
    description: m[4],
  };
}

// El cuerpo del commit sin las firmas (Co-Authored-By:, Signed-off-by:) ni espacios de sobra.
// Un "BREAKING CHANGE:" se queda: explica qué se rompe.
export function commitDetails(body: string): string {
  return body
    .split("\n")
    .filter((l) => !/^(Co-Authored-By|Signed-off-by|Reviewed-by):/i.test(l.trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// El commit que crea el propio script de versiones: no cuenta como cambio.
export function isReleaseCommit(c: Commit): boolean {
  return c.type === "chore" && c.scope === "release";
}

export function bumpFor(commits: Commit[]): Bump | null {
  if (commits.some((c) => c.breaking)) return "major";
  if (commits.some((c) => c.type === "feat")) return "minor";
  if (commits.some((c) => c.type === "fix" || c.type === "perf")) return "patch";
  return null;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function isSemver(v: string): boolean {
  return SEMVER.test(v);
}

export function nextVersion(current: string, bump: Bump): string {
  const m = SEMVER.exec(current);
  if (!m) throw new Error(`"${current}" no es una versión MAYOR.MENOR.PARCHE`);
  const [major, minor, patch] = m.slice(1).map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

// ¿a es más nueva que b? (las dos MAYOR.MENOR.PARCHE)
export function isNewer(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

// Qué va en cada sección del CHANGELOG. docs, test, chore, ci, build y style no se listan:
// le importan a quien programa nexa, no a quien lo usa.
const SECTIONS: { title: string; match: (c: Commit) => boolean }[] = [
  { title: "Cambios que rompen", match: (c) => c.breaking },
  { title: "Nuevo", match: (c) => !c.breaking && c.type === "feat" },
  { title: "Arreglos", match: (c) => !c.breaking && c.type === "fix" },
  { title: "Mejoras", match: (c) => !c.breaking && ["perf", "refactor", "revert"].includes(c.type ?? "") },
  { title: "Otros", match: (c) => c.type === null },
];

export function changelogSection(version: string, date: string, commits: Commit[]): string {
  const lines = [`## v${version} — ${date}`, ""];
  let listed = 0;
  for (const s of SECTIONS) {
    const items = commits.filter(s.match);
    if (!items.length) continue;
    lines.push(`### ${s.title}`, "");
    for (const c of items) {
      const scope = c.scope ? `**${c.scope}:** ` : "";
      lines.push(`- ${scope}${c.description} (${c.hash.slice(0, 7)})`);
      // La explicación del commit, dentro de la viñeta: qué pasaba antes y qué cambió.
      if (c.details) lines.push("", ...c.details.split("\n").map((l) => (l.trim() ? `  ${l}` : "")), "");
    }
    lines.push("");
    listed += items.length;
  }
  if (!listed) lines.push("Sin cambios visibles para quien usa nexa.", "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\n+$/, "\n");
}

const CHANGELOG_TITLE = "# Cambios en nexa\n\nCada versión, de la más nueva a la más vieja. Lo genera `npm run release` a partir de los commits.\n";

// Agrega la sección nueva arriba de las anteriores (o crea el archivo si no existe).
export function prependChangelog(existing: string | null, section: string): string {
  if (!existing || !existing.trim()) return `${CHANGELOG_TITLE}\n${section}`;
  const at = existing.search(/^## /m);
  if (at === -1) return `${existing.trimEnd()}\n\n${section}`;
  return `${existing.slice(0, at)}${section}\n${existing.slice(at)}`;
}

// --- Para `nexa update` ---

// La versión más nueva entre etiquetas como "v0.2.0" (ignora las que no son vMAYOR.MENOR.PARCHE).
export function latestVersion(tags: string[]): string | null {
  let best: string | null = null;
  for (const t of tags) {
    const v = t.trim().replace(/^v/, "");
    if (!t.trim().startsWith("v") || !isSemver(v)) continue;
    if (!best || isNewer(v, best)) best = v;
  }
  return best;
}

// Del CHANGELOG, solo las secciones de versiones más nuevas que `current`: lo que te vas a encontrar.
export function changesSince(changelog: string, current: string): string {
  const parts = changelog.split(/^(?=## v)/m).slice(1);
  return parts
    .filter((p) => {
      const m = /^## v(\d+\.\d+\.\d+)/.exec(p);
      return m !== null && isNewer(m[1], current);
    })
    .map((p) => p.trimEnd())
    .join("\n\n");
}
