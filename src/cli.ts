#!/usr/bin/env node
// Punto de entrada del CLI `nexa`.
// Cada paso del plan agregará aquí un subcomando nuevo (init, check-spec, normalize, gate...).

import { Command } from "commander";
import { createRequire } from "node:module";

// Leemos la versión desde package.json para no duplicarla.
const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

const program = new Command();

program
  .name("nexa")
  .description("Mini framework personal: create-task y execute-task con Claude Code + GitHub")
  .version(pkg.version);

// Comando de prueba para confirmar que la instalación global funciona.
program
  .command("hello")
  .description("Comprueba que nexa está instalado")
  .action(() => {
    console.log(`nexa ${pkg.version} funcionando en: ${process.cwd()}`);
  });

program.parse();
