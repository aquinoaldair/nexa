// ¿La spec dice lo que se acordó en la entrevista? El formulario del revisor de specs y qué se hace con
// él. Lógica pura: no ejecuta nada. check-spec mira la forma; esto, el contenido.
//
//   falta o contradice   → el redactor lo corrige; si no puede, el task no se abre solo
//   agregado             → el redactor lo quita; si insiste, queda como advertencia

import { z } from "zod";

const FormSchema = z.object({
  acuerdos: z
    .array(z.object({ acuerdo: z.string().min(1), estado: z.enum(["cubierto", "falta", "contradice"]), detalle: z.string().min(1) }))
    .min(1),
  agregados: z.array(z.object({ que: z.string().min(1), detalle: z.string().min(1) })),
});

export type Fidelity =
  | { valid: false; problems: string[] }
  | { valid: true; agreements: number; missing: number; contradicts: number; blocking: string[]; added: string[] };

export function evaluateFidelity(text: string): Fidelity {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { valid: false, problems: ["el archivo no es JSON válido"] };
  }
  const parsed = FormSchema.safeParse(raw);
  if (!parsed.success) {
    return { valid: false, problems: parsed.error.issues.map((i) => `campo "${i.path.join(".") || "(raíz)"}": ${i.message}`) };
  }
  const { acuerdos, agregados } = parsed.data;
  const line = (s: string) => s.replace(/\s+/g, " ").trim();
  return {
    valid: true,
    agreements: acuerdos.length,
    missing: acuerdos.filter((a) => a.estado === "falta").length,
    contradicts: acuerdos.filter((a) => a.estado === "contradice").length,
    blocking: acuerdos
      .filter((a) => a.estado !== "cubierto")
      .map((a) => `${a.estado === "falta" ? "Falta" : "Contradice lo acordado"}: ${line(a.acuerdo)} (${line(a.detalle)})`),
    added: agregados.map((a) => `Nadie lo acordó: ${line(a.que)} (${line(a.detalle)})`),
  };
}
