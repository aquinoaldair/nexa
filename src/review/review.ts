// El formulario del inspector y el veredicto. Lógica pura: no ejecuta nada.
//
// El inspector NO decide si pasa. Llena un formulario (criterio por criterio, con evidencia)
// y nexa calcula el veredicto con reglas fijas:
//   PASA  ⇔  todos los criterios cumplen  y  ningún hallazgo bloquea

import { z } from "zod";

const ReviewSchema = z.object({
  criterios: z.array(
    z.object({
      id: z.string(),
      cumple: z.boolean(),
      evidencia: z.string(),
    }),
  ),
  hallazgos: z.array(
    z.object({
      gravedad: z.enum(["bloquea", "sugerencia"]),
      archivo: z.string().optional(),
      linea: z.number().int().optional(),
      problema: z.string().min(1),
      como_arreglar: z.string().optional(),
    }),
  ),
  resumen: z.string(),
});

export type Review = z.infer<typeof ReviewSchema>;
export type Finding = Review["hallazgos"][number];

export type Evaluation =
  | { valid: false; problems: string[] }
  | {
      valid: true;
      verdict: "PASA" | "NO_PASA";
      review: Review;
      failedCriteria: Review["criterios"];
      blocking: Finding[];
      suggestions: Finding[];
    };

// Revisa el formulario contra los criterios del plano y, si está bien llenado, calcula el veredicto.
export function evaluateReview(text: string, expectedIds: string[]): Evaluation {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { valid: false, problems: [`el archivo no es JSON válido (${(e as Error).message.replace(/\s+/g, " ").slice(0, 120)})`] };
  }

  const parsed = ReviewSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      problems: parsed.error.issues.map((i) => `campo "${i.path.join(".") || "(raíz)"}": ${i.message}`),
    };
  }
  const review = parsed.data;

  // Reglas que el esquema no puede expresar: cubrir TODOS los criterios del plano, con evidencia.
  const problems: string[] = [];
  const seen = new Map<string, number>();
  for (const c of review.criterios) seen.set(c.id, (seen.get(c.id) ?? 0) + 1);
  for (const id of expectedIds) if (!seen.has(id)) problems.push(`falta revisar ${id}`);
  for (const [id, n] of seen) {
    if (!expectedIds.includes(id)) problems.push(`${id} no existe en el plano (los criterios son ${expectedIds.join(", ")})`);
    if (n > 1) problems.push(`${id} aparece ${n} veces; debe aparecer una sola`);
  }
  for (const c of review.criterios) {
    if (c.evidencia.trim() === "") problems.push(`${c.id} no tiene evidencia: si cumple, di dónde; si no, por qué`);
  }
  if (problems.length) return { valid: false, problems };

  const failedCriteria = review.criterios.filter((c) => !c.cumple);
  const blocking = review.hallazgos.filter((h) => h.gravedad === "bloquea");
  const suggestions = review.hallazgos.filter((h) => h.gravedad === "sugerencia");
  return {
    valid: true,
    verdict: failedCriteria.length === 0 && blocking.length === 0 ? "PASA" : "NO_PASA",
    review,
    failedCriteria,
    blocking,
    suggestions,
  };
}
