// `nexa config`: muestra la configuración final, ya combinada, y de dónde salió.

import { stringify } from "yaml";
import { loadConfig } from "../config/load.js";

export function runConfig(opts: { json?: boolean }): void {
  const config = loadConfig();

  if (opts.json) {
    console.log(JSON.stringify(config, null, 2));
    return;
  }

  const { sources, ...rest } = config;
  console.log("# Fuentes (de menor a mayor prioridad):");
  console.log("#   1. valores por defecto de nexa");
  console.log(`#   2. global:   ${sources.global ?? "(no existe)"}`);
  console.log(`#   3. proyecto: ${sources.project ?? "(no existe o no estás en un repo)"}`);
  console.log();
  console.log(stringify(rest).trimEnd());
}
