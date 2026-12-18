// Las skills de nexa: instrucciones para el agente con el que platicas (Claude Code, Codex…), para
// que corra los comandos de nexa por ti: /nexa-new <idea>, /nexa-open <borrador>, /nexa-run 12, /nexa-check 12.
// Siguen el formato abierto de Agent Skills (una carpeta con SKILL.md): cualquier agente que lo lea
// las puede usar.
//
// Viven en la carpeta skills/ de nexa y se copian a donde cada agente las busca. Cada copia lleva la
// marca "nexa:skill" con la versión: así nexa sabe cuáles son suyas (nunca toca otras) y `nexa update`
// las cambia por las de la versión nueva.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// La carpeta skills/ de esta instalación de nexa (este archivo vive en dist/skills/ o src/skills/).
export const BUNDLED_DIR = fileURLToPath(new URL("../../skills/", import.meta.url));
const MARK = "<!-- nexa:skill";

export interface Skill {
  name: string;
  text: string;
}

export interface SkillHome {
  agent: string;
  bin: string; // el programa del agente: si está instalado, se le instalan las skills
  dir: string;
}

// Dónde busca cada agente las skills de tu usuario (las que valen en todos tus proyectos).
export function knownHomes(home = homedir()): SkillHome[] {
  return [
    { agent: "Claude Code", bin: "claude", dir: join(home, ".claude", "skills") },
    { agent: "Codex", bin: "codex", dir: join(home, ".agents", "skills") },
  ];
}

// Las skills que trae esta versión, con su versión escrita en la marca.
export function bundledSkills(version: string, dir = BUNDLED_DIR): Skill[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, "SKILL.md")))
    .map((e) => ({ name: e.name, text: readFileSync(join(dir, e.name, "SKILL.md"), "utf8").replaceAll("{{version}}", `v${version}`) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Las skills de nexa que hay en una carpeta: se reconocen por su marca, no por el nombre.
export function installedIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => {
      const file = join(dir, name, "SKILL.md");
      return existsSync(file) && readFileSync(file, "utf8").includes(MARK);
    })
    .sort();
}

// Copia las skills a una carpeta y quita las de nexa que esta versión ya no trae. Si ya hay una skill
// con el mismo nombre que no es de nexa, no la pisa.
export function installSkills(dir: string, skills: Skill[]): { installed: string[]; skipped: string[]; removed: string[] } {
  mkdirSync(dir, { recursive: true });
  const ours = new Set(installedIn(dir));
  const installed: string[] = [];
  const skipped: string[] = [];
  for (const s of skills) {
    const target = join(dir, s.name);
    if (existsSync(target) && !ours.has(s.name)) {
      skipped.push(s.name);
      continue;
    }
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, "SKILL.md"), s.text);
    installed.push(s.name);
  }
  const names = new Set(skills.map((s) => s.name));
  const removed = [...ours].filter((n) => !names.has(n));
  for (const n of removed) rmSync(join(dir, n), { recursive: true, force: true });
  return { installed, skipped, removed };
}

// Quita las skills de nexa de una carpeta (solo las suyas).
export function removeSkills(dir: string): string[] {
  const ours = installedIn(dir);
  for (const n of ours) rmSync(join(dir, n), { recursive: true, force: true });
  return ours;
}
