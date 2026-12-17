import { describe, expect, it } from "vitest";
import { ProjectConfigSchema, RoleSchema } from "./schema.js";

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
    expect(ProjectConfigSchema.safeParse({ docker: { image: "ficein-app:php8.3.14", workdir: "/var/www", network: "ficein_default" } }).success).toBe(true);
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
