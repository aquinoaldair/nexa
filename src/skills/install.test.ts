import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUNDLED_DIR, bundledSkills, installedIn, installSkills, knownHomes, removeSkills } from "./install.js";

describe("las skills que trae nexa", () => {
  const skills = bundledSkills("9.9.9");

  it("son new, open, run y check", () => {
    expect(skills.map((s) => s.name)).toEqual(["nexa-check", "nexa-new", "nexa-open", "nexa-run"]);
  });

  it("siguen el formato de Agent Skills: name igual a la carpeta y una descripción corta", () => {
    for (const s of skills) {
      const front = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/.exec(s.text);
      expect(front, s.name).not.toBeNull();
      expect(front![1]).toBe(s.name);
      expect(front![2].length).toBeLessThanOrEqual(1024);
      expect(s.name.length).toBeLessThanOrEqual(64);
    }
  });

  it("llevan la marca de nexa con la versión, y ningún {{…}} sin cambiar", () => {
    for (const s of skills) {
      expect(s.text).toContain("<!-- nexa:skill v9.9.9");
      expect(s.text).not.toMatch(/\{\{/);
    }
  });

  it("cada una dice qué comando de nexa corre", () => {
    const text = (name: string) => skills.find((s) => s.name === name)!.text;
    expect(text("nexa-run")).toContain("nexa task run <número>");
    expect(text("nexa-open")).toContain("nexa task open <nombre>");
    expect(text("nexa-check")).toContain("nexa task check <número> --json");
    expect(text("nexa-new")).toContain('nexa task new "<idea>" --chat');
  });

  it("vienen de la carpeta skills/ de nexa", () => {
    expect(readdirSync(BUNDLED_DIR).sort()).toEqual(["nexa-check", "nexa-new", "nexa-open", "nexa-run"]);
  });
});

describe("instalar y quitar", () => {
  let dir: string;
  const skill = (name: string, version = "1.0.0") => ({ name, text: `---\nname: ${name}\n---\n<!-- nexa:skill v${version} -->\n` });
  const foreign = (name: string) => {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, "SKILL.md"), "---\nname: x\n---\notra\n");
  };
  beforeEach(() => {
    dir = join(mkdtempSync(join(tmpdir(), "nexa-skills-")), "skills");
  });
  afterEach(() => rmSync(join(dir, ".."), { recursive: true, force: true }));

  it("crea la carpeta y copia cada skill", () => {
    expect(installSkills(dir, [skill("nexa-run"), skill("nexa-open")])).toEqual({ installed: ["nexa-run", "nexa-open"], skipped: [], removed: [] });
    expect(readFileSync(join(dir, "nexa-run", "SKILL.md"), "utf8")).toContain("nexa:skill v1.0.0");
    expect(installedIn(dir)).toEqual(["nexa-open", "nexa-run"]);
  });

  it("al reinstalar cambia la versión y quita la que ya no viene", () => {
    installSkills(dir, [skill("nexa-run"), skill("nexa-vieja")]);
    expect(installSkills(dir, [skill("nexa-run", "2.0.0")])).toEqual({ installed: ["nexa-run"], skipped: [], removed: ["nexa-vieja"] });
    expect(readFileSync(join(dir, "nexa-run", "SKILL.md"), "utf8")).toContain("nexa:skill v2.0.0");
    expect(existsSync(join(dir, "nexa-vieja"))).toBe(false);
  });

  it("nunca pisa ni quita una skill que no es de nexa, aunque se llame igual", () => {
    foreign("nexa-run");
    foreign("mi-skill");
    expect(installSkills(dir, [skill("nexa-run"), skill("nexa-open")])).toEqual({ installed: ["nexa-open"], skipped: ["nexa-run"], removed: [] });
    expect(readFileSync(join(dir, "nexa-run", "SKILL.md"), "utf8")).toContain("otra");
    expect(removeSkills(dir)).toEqual(["nexa-open"]);
    expect(readdirSync(dir).sort()).toEqual(["mi-skill", "nexa-run"]);
  });

  it("sin la carpeta no hay nada instalado ni nada que quitar", () => {
    expect(installedIn(dir)).toEqual([]);
    expect(removeSkills(dir)).toEqual([]);
  });

  it("Claude Code las busca en ~/.claude/skills y Codex en ~/.agents/skills", () => {
    expect(knownHomes("/h").map((h) => [h.bin, h.dir])).toEqual([
      ["claude", "/h/.claude/skills"],
      ["codex", "/h/.agents/skills"],
    ]);
  });
});
