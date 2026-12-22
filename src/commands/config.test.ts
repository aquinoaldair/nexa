import { describe, expect, it } from "vitest";
import { hideKey } from "./config.js";

describe("hideKey", () => {
  it("nexa config muestra el servidor de commander, no la llave", () => {
    expect(hideKey("https://commander.example.test/AbC123llave/mcp")).toBe("https://commander.example.test/… (oculta: lleva tu llave)");
    expect(hideKey("no es url")).toBe("(oculta: lleva tu llave)");
  });
});
