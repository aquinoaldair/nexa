#!/usr/bin/env node
// Punto de entrada del CLI `nexa`.
// Aquí solo se REGISTRAN los comandos; la lógica de cada uno vive en src/commands/.

import { Command, Option } from "commander";
import { createRequire } from "node:module";
import { runAgentsList, runAgentsPreview, runAgentsTest } from "./commands/agents.js";
import { runCheckSpec } from "./commands/check-spec.js";
import { runConfig } from "./commands/config.js";
import { runInit } from "./commands/init.js";
import { runTaskNew } from "./commands/task-new.js";
import { runOpen } from "./commands/task-parts.js";
import { runTaskCheck } from "./commands/task-check.js";
import { runTaskSubmit } from "./commands/task-submit.js";
import { runTaskRun } from "./commands/task-run.js";
import { runTaskClean } from "./commands/task-clean.js";
import { runTaskEdit } from "./commands/task-edit.js";
import { runTaskHistory } from "./commands/task-history.js";
import { runTaskSetup } from "./commands/task-setup.js";
import { runSkillsInstall, runSkillsRemove } from "./commands/skills.js";
import { runStats } from "./commands/stats.js";
import { runUpdate } from "./commands/update.js";
import { NexaError } from "./errors.js";

// Leemos la versión desde package.json para no duplicarla.
const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

const program = new Command();

program
  .name("nexa")
  .description("Mini framework personal: planea y ejecuta tasks con agentes de IA + GitHub o GitLab")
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

program
  .command("check-spec")
  .description("Revisa que una spec tenga todas sus partes (sin IA)")
  .argument("<archivo>", "ruta al spec.md")
  .option("--json", "salida en JSON (para otros programas)")
  .action((file, opts) => runCheckSpec(file, opts));

program
  .command("update")
  .description("Actualiza nexa a la última versión publicada")
  .option("--check", "solo dice si hay una versión nueva, sin cambiar nada")
  .action((opts) => runUpdate(opts));

program
  .command("stats")
  .description("Cómo van tus tasks en todos los proyectos de esta máquina: entregas, tiempos, qué falla y PRs unidos")
  .option("--dias <n>", 'los últimos n días, o "todo"', "30")
  .option("--repo", "solo el repo donde estás")
  .option("--sin-red", "no preguntar a GitHub o GitLab si los PRs se unieron")
  .option("--json", "las mismas cuentas en JSON")
  .action((opts) => runStats(opts));

// Subcomandos agrupados: nexa task new | open | check | submit | run
const task = program.command("task").description("Planear y ejecutar tasks");

task
  .command("new")
  .description("De una idea a un task abierto: entrevista, redactor, revisión de formato y task open")
  .argument("<idea>", 'lo que quieres hacer, entre comillas. Ej: "agregar el marcador"')
  .option("--slug <nombre>", "nombre del borrador (por defecto, sale de la idea)")
  .option("--reuse-interview", "reutiliza la entrevista existente y solo vuelve a escribir la spec")
  .option("--continue", "con --chat: retoma una entrevista guardada donde se quedó (en la terminal: nexa task edit <nombre>)")
  .option("-f, --force", "borra el borrador existente y empieza de cero")
  .option("--no-open", "no abrir el task: solo dejar el borrador (después: nexa task open <nombre>)")
  .option("--chat", "la entrevista la hace el agente de tu chat: imprime su guía y no abre otra sesión (lo usa la skill /nexa-new)")
  .action((idea, opts) => runTaskNew(idea, opts));

task
  .command("open")
  .description("Abre el task de una spec aprobada (o todos, si el trabajo se dividió): issue en GitHub o GitLab, rama, worktree y spec archivada")
  .argument("<nombre>", "nombre del borrador (la carpeta dentro de .nexa/drafts/)")
  .action((slug) => runOpen(slug));

task
  .command("setup")
  .description("Prepara el worktree con commands.setup (instalar dependencias, copiar un .env...)")
  .action(() => runTaskSetup());

task
  .command("check")
  .description("Control de calidad sin IA de un task: worktree limpio, commits, conflictos, dependencias y pruebas")
  .argument("[numero]", "número del task (por defecto, el del worktree donde estás)")
  .option("--json", "salida en JSON (para otros programas)")
  .action((n, opts) => runTaskCheck(n, opts));

task
  .command("submit")
  .description("Entrega el trabajo: control de calidad, code review contra la spec y PR")
  .action(() => runTaskSubmit());

task
  .command("run")
  .description("Todo el ciclo con IA: el coder programa, nexa revisa y corrige hasta 5 veces, y abre el PR")
  .argument("<numero>", "número del task (el del issue), por ejemplo 3")
  .action((n) => runTaskRun(n));

task
  .command("history")
  .description("Resumen de las corridas de task run en este repo: intentos, qué falla y cuánto tarda")
  .option("--json", "el resumen completo en JSON")
  .action((opts) => runTaskHistory(opts));

task
  .command("edit")
  .description("Cambia la spec de un task: retoma la entrevista, rehace la spec y, si el task ya está abierto, la actualiza en su rama y en el issue")
  .argument("<nombre|numero>", "el nombre de un borrador, o el número de un task ya abierto")
  .option("--sin-entrevista", "no volver a platicar: solo rehacer la spec (por ejemplo, si editaste entrevista.md a mano)")
  .option("--no-open", "si es un borrador, no abrirlo al aprobarse la spec")
  .action((target, opts) => runTaskEdit(target, opts));

task
  .command("clean")
  .description("Quita los tasks terminados: worktree, rama local y rama remota (pregunta antes)")
  .argument("[numero]", "un task en particular, aunque su PR se haya cerrado sin unir o no tenga PR")
  .option("-y, --yes", "no preguntar")
  .action((n, opts) => runTaskClean(n, opts));

// Subcomandos agrupados: nexa agents list | preview | test
const skills = program.command("skills").description("Usar nexa desde el chat de tu agente: /nexa-new, /nexa-run y /nexa-check");

skills
  .command("install")
  .description("Instala las skills de nexa en tus agentes (Claude Code, Codex)")
  .option("--dir <carpeta>", "otra carpeta donde tu agente busca skills")
  .addOption(new Option("--refresh", "solo donde ya estaban (lo usa nexa update)").hideHelp())
  .action((opts) => runSkillsInstall(opts));

skills
  .command("remove")
  .description("Quita las skills de nexa de tus agentes (solo las de nexa)")
  .option("--dir <carpeta>", "otra carpeta donde las instalaste")
  .action((opts) => runSkillsRemove(opts));

const agents = program.command("agents").description("Agentes de IA configurados");

agents
  .command("list")
  .description("Lista los agentes y qué roles usa cada uno")
  .action(() => runAgentsList());

agents
  .command("preview")
  .description("Muestra el comando exacto que se ejecutaría para un rol, sin ejecutarlo")
  .argument("<rol>", "planner | spec_writer | coder | reviewer")
  .argument("[prompt]", "texto de prueba", "Hola")
  .option("--interactive", "usa la plantilla interactiva en vez de la headless")
  .action((rol, prompt, opts) => runAgentsPreview(rol, prompt, { mode: opts.interactive ? "interactive" : "headless" }));

agents
  .command("test")
  .description("Pide a cada agente que responda OK (llamada real a la IA)")
  .argument("[agentes...]", "nombres de agentes; por defecto todos")
  .option("-t, --timeout <segundos>", "tiempo máximo por agente", "120")
  .action((names, opts) => runAgentsTest(names, opts));

// Errores esperados (NexaError) se muestran limpios, sin stack trace.
// Cualquier otro error sí muestra el stack: es un bug de nexa.
// parseAsync (no parse) para que también atrape errores de comandos asíncronos como `agents test`.
try {
  await program.parseAsync();
} catch (e) {
  if (e instanceof NexaError) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
  throw e;
}
