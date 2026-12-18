// `nexa skills install` / `nexa skills remove`: pone (o quita) las skills de nexa en los agentes que
// tienes instalados, para usar nexa desde el chat: /nexa-open, /nexa-run y /nexa-check.

import { homedir } from "node:os";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { NexaError } from "../errors.js";
import { toolOnPath } from "../project/detect.js";
import { bundledSkills, installedIn, installSkills, knownHomes, removeSkills, type SkillHome } from "../skills/install.js";

const version = (createRequire(import.meta.url)("../../package.json") as { version: string }).version;
const tilde = (dir: string) => (dir.startsWith(homedir()) ? `~${dir.slice(homedir().length)}` : dir);
const customHome = (dir: string): SkillHome => ({ agent: "Tu carpeta", bin: "", dir: resolve(dir) });

// refresh: solo donde ya estaban (lo usa nexa update, sin decir nada si no hay ninguna).
export function runSkillsInstall(opts: { dir?: string; refresh?: boolean }): void {
  const skills = bundledSkills(version);
  const targets = opts.dir
    ? [customHome(opts.dir)]
    : knownHomes().filter((h) => (opts.refresh ? installedIn(h.dir).length > 0 : toolOnPath(h.bin)));
  if (!targets.length) {
    if (opts.refresh) return;
    throw new NexaError(
      "No encontré Claude Code ni Codex instalados.\n" +
        "  Si usas otro agente que lea skills (carpetas con SKILL.md), dile dónde las busca: nexa skills install --dir <carpeta>",
    );
  }
  for (const h of targets) {
    const r = installSkills(h.dir, skills);
    if (r.installed.length) console.log(`✓ ${h.agent}: ${r.installed.join(", ")}  (${tilde(h.dir)})`);
    if (r.skipped.length) console.log(`  ⚠ No toqué ${r.skipped.join(", ")} en ${tilde(h.dir)}: ya hay una skill con ese nombre que no es de nexa.`);
    if (r.removed.length) console.log(`  · Quité ${r.removed.join(", ")}: esta versión ya no la trae.`);
  }
  if (opts.refresh) return;
  console.log("\nÚsalas desde tu agente, dentro de un proyecto con nexa (en Claude Code, con /):");
  console.log("  /nexa-new <idea>        te entrevista en el chat y nexa dibuja el plano");
  console.log("  /nexa-open <borrador>   hace oficial un plano aprobado: issue, rama y mesa de trabajo");
  console.log("  /nexa-run <número>      el coder programa, nexa revisa y abre el PR (corre en segundo plano)");
  console.log("  /nexa-check <número>    el control de calidad sin IA");
  console.log('  O pídelo con tus palabras: "corre el task 12 con nexa".');
  console.log("\nnexa update las mantiene al día. Para quitarlas: nexa skills remove");
}

export function runSkillsRemove(opts: { dir?: string }): void {
  const homes = opts.dir ? [customHome(opts.dir)] : knownHomes();
  let any = false;
  for (const h of homes) {
    const removed = removeSkills(h.dir);
    if (removed.length) console.log(`✓ ${h.agent}: quité ${removed.join(", ")}  (${tilde(h.dir)})`);
    any ||= removed.length > 0;
  }
  if (!any) console.log("No había skills de nexa instaladas.");
}
