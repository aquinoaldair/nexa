// `nexa check-spec <archivo>`: el revisor de formato de la spec, desde la terminal.
// Código de salida: 0 = aprobado, 1 = rechazado. Así otros comandos (y scripts) pueden usarlo.

import { existsSync, readFileSync } from "node:fs";
import { NexaError } from "../errors.js";
import { checkSpec, type Finding } from "../spec/check.js";
import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";

function format(f: Finding): string {
  const mark = f.level === "error" ? "✗" : "⚠";
  const where = f.line ? `línea ${f.line}: ` : "";
  return `  ${mark} ${where}${f.message}`;
}

export function runCheckSpec(file: string, opts: { json?: boolean }): void {
  if (!existsSync(file)) throw new NexaError(`No existe el archivo ${file}`);
  // Las reglas dependen del proyecto (¿tiene pruebas de navegador?): se usa el .nexa.yml de aquí, si hay.
  const e2e = findRepoRoot() ? loadConfig().commands.e2e : undefined;
  const result = checkSpec(readFileSync(file, "utf8"), { e2e });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(file);
    // Errores primero (lo que hay que arreglar), luego advertencias; cada grupo en orden de línea.
    const byLine = (a: Finding, b: Finding) => (a.line ?? 0) - (b.line ?? 0);
    [...result.errors].sort(byLine).forEach((f) => console.log(format(f)));
    [...result.warnings].sort(byLine).forEach((f) => console.log(format(f)));

    const nE = result.errors.length;
    const nW = result.warnings.length;
    const w = nW ? `, ${nW} advertencia${nW === 1 ? "" : "s"}` : "";
    console.log(
      result.ok
        ? `\n✓ APROBADO · ${result.criteria.length} criterio${result.criteria.length === 1 ? "" : "s"}${w}`
        : `\n✗ RECHAZADO · ${nE} error${nE === 1 ? "" : "es"}${w}`,
    );
  }

  if (!result.ok) process.exitCode = 1;
}
