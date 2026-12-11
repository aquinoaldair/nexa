#!/usr/bin/env node
// Punto de entrada del CLI `nexa`.
// Aquí solo se REGISTRAN los comandos; la lógica de cada uno vive en src/commands/.

import { Command } from "commander";
import { createRequire } from "node:module";
import { runConfig } from "./commands/config.js";
import { runInit } from "./commands/init.js";
import { ConfigError } from "./config/load.js";

// Leemos la versión desde package.json para no duplicarla.
const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

const program = new Command();

program
  .name("nexa")
  .description("Mini framework personal: create-task y execute-task con agentes de IA + GitHub")
  .version(pkg.version);

program
  .command("init")
  .description("Crea .nexa.yml en este repo (y la config global si no existe)")
  .option("-f, --force", "sobrescribe .nexa.yml si ya existe")
  .action((opts) => runInit(opts));

program
  .command("config")
  .description("Muestra la configuración final combinada")
  .option("--json", "salida en JSON")
  .action((opts) => runConfig(opts));

// Errores esperados (config inválida, etc.) se muestran limpios, sin stack trace.
// Cualquier otro error sí muestra el stack: es un bug de nexa.
try {
  program.parse();
} catch (e) {
  if (e instanceof ConfigError) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
  throw e;
}
