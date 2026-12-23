// Lo que el coder recibe cuando un intento no pasa: la lista exacta de qué corregir.
// Lógica pura: convierte los resultados de task check o del revisor en texto para el prompt.

import type { Evaluation } from "../review/review.js";

type PassedEvaluation = Extract<Evaluation, { valid: true }>;

interface CheckLineLike {
  name: string;
  ok: boolean;
  skipped?: boolean;
  detail: string;
}

const HEADER = "## Lo que falló en el intento anterior\n\nYa hay trabajo hecho en esta rama (míralo con `git log` y `git diff`). No empieces de cero: corrige esto.\n";

// task check no pasó: las revisiones marcadas con ✗, con su detalle completo.
export function feedbackFromCheck(checks: CheckLineLike[]): string {
  const failed = checks.filter((c) => !c.ok && !c.skipped);
  const lines = [HEADER, "El control de calidad automático (sin IA) no pasó:", ""];
  for (const c of failed) {
    lines.push(`### ✗ ${c.name}`, "", "```", c.detail.trim(), "```", "");
  }
  return lines.join("\n");
}

// El revisor dijo NO PASA: criterios sin cumplir y hallazgos que bloquean.
export function feedbackFromReview(e: PassedEvaluation): string {
  const lines = [HEADER, "El control de calidad pasó, pero el revisor comparó el cambio con la spec y encontró esto:", ""];
  if (e.failedCriteria.length) {
    lines.push("### Criterios que no se cumplen", "");
    for (const c of e.failedCriteria) lines.push(`- **${c.id}**: ${c.evidencia.trim()}`);
    lines.push("");
  }
  if (e.blocking.length) {
    lines.push("### Problemas que hay que arreglar", "");
    for (const h of e.blocking) {
      const where = h.archivo ? `\`${h.archivo}${h.linea ? `:${h.linea}` : ""}\`: ` : "";
      lines.push(`- ${where}${h.problema.trim()}${h.como_arreglar ? `\n  Cómo arreglarlo: ${h.como_arreglar.trim()}` : ""}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

// Se acabó el tiempo del intento.
export function feedbackFromTimeout(minutes: number): string {
  return [
    HEADER,
    `El intento anterior se cortó porque pasó el límite de ${minutes} minutos.`,
    "Trabaja en pasos más chicos y haz commit seguido, para que nada se pierda si vuelve a pasar.",
    "",
  ].join("\n");
}

// Una corrida anterior se cortó y el coder dejó archivos sin commit.
export function feedbackFromLeftovers(files: string[]): string {
  return [
    HEADER,
    "La corrida anterior se detuvo con cambios sin commit, hechos por el coder. Revísalos: termina y haz commit de lo que sirva, y quita lo que no:",
    "",
    ...files.slice(0, 30).map((f) => `- \`${f}\``),
    ...(files.length > 30 ? [`- … y ${files.length - 30} más (\`git status\`)`] : []),
    "",
  ].join("\n");
}
