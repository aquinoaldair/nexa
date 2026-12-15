import { describe, expect, it } from "vitest";
import { RoleSchema } from "./schema.js";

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
