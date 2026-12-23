import { describe, expect, it } from "vitest";
import { GlobalConfigSchema, ProjectConfigSchema, RoleSchema } from "./schema.js";

describe("RoleSchema: esfuerzo", () => {
  it("acepta los niveles conocidos", () => {
    for (const effort of ["minimal", "low", "medium", "high", "xhigh", "max"]) {
      expect(RoleSchema.safeParse({ agent: "claude", effort }).success).toBe(true);
    }
  });
  it("rechaza un nivel mal escrito, en vez de ignorarlo", () => {
    expect(RoleSchema.safeParse({ agent: "claude", effort: "altisimo" }).success).toBe(false);
  });
});

describe("docker en .nexa.yml", () => {
  it("acepta imagen, carpeta y red; rechaza lo que rompería el comando de terminal", () => {
    expect(ProjectConfigSchema.safeParse({ docker: { image: "tienda-app:php8.3.14", workdir: "/var/www", network: "tienda_default" } }).success).toBe(true);
    expect(ProjectConfigSchema.safeParse({ docker: { image: "app; rm -rf /", workdir: "/var/www" } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ docker: { image: "app", workdir: "var/www" } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ docker: { image: "app" } }).success).toBe(false);
  });
});

describe("docker.services y docker.databases", () => {
  it("acepta servicios y bases; rechaza nombres que romperían el comando de la base", () => {
    const ok = { image: "app", workdir: "/var/www", services: ["db"], databases: ["app_test"] };
    expect(ProjectConfigSchema.safeParse({ docker: ok }).success).toBe(true);
    expect(ProjectConfigSchema.safeParse({ docker: { ...ok, databases: ["x`; drop"] } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ docker: { ...ok, services: [] } }).success).toBe(false);
  });
});

describe("profile", () => {
  it("va en la config personal: dev o product", () => {
    expect(GlobalConfigSchema.safeParse({ profile: "product" }).success).toBe(true);
    expect(GlobalConfigSchema.safeParse({ profile: "dev" }).success).toBe(true);
    expect(GlobalConfigSchema.safeParse({ profile: "pm" }).success).toBe(false);
  });
  it("en .nexa.yml se rechaza con un mensaje que dice dónde va", () => {
    const r = ProjectConfigSchema.safeParse({ profile: "product" });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0].message).toContain("va en tu config personal (~/.config/nexa/config.yml)");
  });
});

describe("commander", () => {
  it("el proyecto va en .nexa.yml; la URL con la llave, solo en la config personal", () => {
    expect(ProjectConfigSchema.safeParse({ commander: { project: 12, assignee: 34 } }).success).toBe(true);
    expect(ProjectConfigSchema.safeParse({ commander: { project: "0f6c2d1e-1111-4a2b-9c3d-123456789abc", board: "Principal" } }).success).toBe(true);
    expect(ProjectConfigSchema.safeParse({ commander: { board: 5 } }).success).toBe(false);
    const leaked = ProjectConfigSchema.safeParse({ commander: { project: 12, url: "https://c.test/llave/mcp" } });
    expect(leaked.success).toBe(false);
    expect(leaked.error!.issues[0].message).toContain("lleva tu llave: va en tu config personal");
    expect(GlobalConfigSchema.safeParse({ commander: { url: "https://c.test/llave/mcp" } }).success).toBe(true);
    expect(GlobalConfigSchema.safeParse({ commander: { url: "no es url" } }).success).toBe(false);
  });
});
