// El Pull Request: título y cuerpo. Lógica pura, sin ejecutar nada.

import type { Evaluation } from "../review/review.js";

type PassedReview = Extract<Evaluation, { valid: true }>;

// El tipo del PR sale de los commits del task, según lo que más pesa:
// si hay un feat, es feat aunque también haya fixes. Las pruebas casi siempre acompañan un cambio,
// así que test solo gana si el PR es solo de pruebas; la spec (docs) pesa lo menos.
const TYPE_PRIORITY = ["feat", "fix", "perf", "refactor", "build", "ci", "style", "chore", "revert", "test", "docs"];

export function prType(commitSubjects: string[]): string {
  const types = new Set(commitSubjects.map((s) => /^([a-z]+)/.exec(s)?.[1]).filter(Boolean));
  return TYPE_PRIORITY.find((t) => types.has(t)) ?? "chore";
}

// "Agregar `getLeader`…" -> "feat: agregar `getLeader`…" (Conventional Commits, como tus commits)
export function prTitle(commitSubjects: string[], specTitle: string): string {
  const t = specTitle.trim();
  return `${prType(commitSubjects)}: ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
}

export interface PrBodyInput {
  issue: number;
  specUrl: string;
  sha: string;
  review: PassedReview;
  checks: { name: string; ok: boolean; skipped?: boolean; detail: string }[];
  manualChecks?: string[]; // la "Revisión manual" de la spec: lo que solo una persona puede comprobar
  dependencyNotice?: string | null; // si el PR cambia dependencias: qué instalar después de unirlo
  division?: string | null; // "Parte 2 de 3 de «pagos»"
  dependsOn?: string[]; // lo que necesitaba tener unido
  captures?: PrCaptures; // solo si la spec pide capturas
}

// Las capturas que pidió la spec, ya subidas a la forja.
export interface PrCaptures {
  images: { title: string; url: string }[];
  stale?: string | null; // el commit en el que se tomaron, si no es el del PR
  failed?: number; // cuántas no se pudieron subir
  notUploaded?: { count: number; reason: string }; // la forja no permite subirlas (GitHub)
}

// "## 📸 Así se ve": lo primero que ve quien revisa un cambio que se ve.
function capturesSection({ images, stale, failed = 0, notUploaded }: PrCaptures): string[] {
  const lines = ["## 📸 Así se ve", ""];
  if (notUploaded) {
    lines.push(`${notUploaded.count} captura${notUploaded.count === 1 ? "" : "s"} en \`.nexa/capturas/\` del worktree: ${notUploaded.reason}.`, "");
    return lines;
  }
  if (!images.length && !failed) {
    lines.push("> ⚠️ La spec pedía capturas, pero el coder no dejó ninguna.", "");
    return lines;
  }
  for (const img of images) lines.push(`**${cell(img.title)}**`, "", `![${cell(img.title)}](${img.url})`, "");
  if (failed) lines.push(`_${failed} captura${failed === 1 ? "" : "s"} no se pudo subir._`, "");
  if (stale) lines.push(`_Se tomaron en el commit ${stale.slice(0, 7)}, antes de los últimos cambios._`, "");
  return lines;
}

// Celda de tabla en markdown: un solo renglón y sin romper columnas.
const cell = (s: string) => s.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

export function prBody({ issue, specUrl, sha, review, checks, manualChecks = [], dependencyNotice = null, division, dependsOn = [], captures }: PrBodyInput): string {
  const lines: string[] = [];
  lines.push(`Closes #${issue}`, "");
  lines.push(`📐 [Spec del task](${specUrl})`, "");
  if (division) lines.push(`🧩 ${division}`, "");
  if (dependsOn.length) lines.push(`🔗 Depende de: ${dependsOn.join("; ")}`, "");
  // Sin pruebas, el ✅ del revisor es una opinión: quien une el PR tiene que saberlo antes de unir.
  const notRun = (name: string) => checks.some((c) => c.name === name && c.skipped && c.ok);
  if (notRun("test")) {
    lines.push(
      "> ⚠️ **Sin pruebas automáticas:** nadie corrió este código, solo lo revisó la IA. Pruébalo antes de " +
        "unir. Para que nexa lo compruebe, haz un task que agregue pruebas y ponga `test:` en .nexa.yml.",
      "",
    );
  }
  if (captures) lines.push(...capturesSection(captures));
  lines.push("## Revisor: criterio por criterio", "");
  lines.push("| | Criterio | Evidencia |", "|---|---|---|");
  for (const c of review.review.criterios) lines.push(`| ${c.cumple ? "✅" : "❌"} | ${c.id} | ${cell(c.evidencia)} |`);
  lines.push("", `> ${cell(review.review.resumen)}`, "");
  if (review.suggestions.length) {
    lines.push("**Sugerencias (opcionales):**", "");
    for (const h of review.suggestions) {
      const where = h.archivo ? `\`${h.archivo}${h.linea ? `:${h.linea}` : ""}\` · ` : "";
      lines.push(`- ${where}${cell(h.problema)}${h.como_arreglar ? ` → ${cell(h.como_arreglar)}` : ""}`);
    }
    lines.push("");
  }
  const pending = [...(dependencyNotice ? [dependencyNotice] : []), ...manualChecks];
  if (pending.length) {
    lines.push("## Revisión manual (para ti)", "");
    lines.push("Las pruebas y el revisor no pueden comprobar esto:", "");
    for (const m of pending) lines.push(`- [ ] ${m}`);
    if (manualChecks.length && notRun("e2e")) {
      lines.push(
        "",
        "_Con pruebas de navegador (`e2e:` en .nexa.yml), nexa comprobaría lo que se ve y se hace en la página, y pondría capturas aquí._",
      );
    }
    lines.push("");
  }
  lines.push("## Control de calidad", "");
  for (const c of checks) {
    const mark = c.skipped ? "·" : c.ok ? "✅" : "❌";
    lines.push(`- ${mark} **${c.name}** — ${cell(c.detail.split("\n")[0])}`);
  }
  lines.push("", "---", `_Verificado y revisado en el commit ${sha.slice(0, 7)}. Creado con nexa._`, "");
  return lines.join("\n");
}
