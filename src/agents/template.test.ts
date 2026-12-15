// Tests de la parte más delicada: que el prompt llegue intacto y la plantilla se respete.

import { describe, expect, it } from "vitest";
import { buildArgv, resolveEffort, resolveModel, tokenize } from "./template.js";
import type { Agent } from "../config/schema.js";

const claude: Agent = {
  interactive: "claude {model_flag} {prompt}",
  headless: "claude -p {model_flag} {prompt}",
  model_flag: "--model {model}",
};

describe("tokenize", () => {
  it("parte por espacios", () => {
    expect(tokenize("claude -p  {prompt}")).toEqual(["claude", "-p", "{prompt}"]);
  });

  it("respeta comillas dobles y simples", () => {
    expect(tokenize(`tool --name "dos palabras" 'otra cosa'`)).toEqual(["tool", "--name", "dos palabras", "otra cosa"]);
  });

  it("no expande variables ni interpreta ; o |", () => {
    expect(tokenize("echo $HOME ; rm | x")).toEqual(["echo", "$HOME", ";", "rm", "|", "x"]);
  });

  it("falla con comillas sin cerrar", () => {
    expect(() => tokenize(`tool "abierta`)).toThrow(/sin cerrar/);
  });
});

describe("buildArgv", () => {
  it("sin modelo, {model_flag} desaparece", () => {
    expect(buildArgv("claude", claude, "headless", "hola")).toEqual(["claude", "-p", "hola"]);
  });

  it("con modelo, {model_flag} se expande en dos piezas", () => {
    expect(buildArgv("claude", claude, "headless", "hola", { model: "opus" })).toEqual(["claude", "-p", "--model", "opus", "hola"]);
  });

  it("un prompt peligroso llega intacto como UNA sola pieza", () => {
    const evil = `Revisa "esto"; rm -rf ~ && echo $HOME\nlínea 2 'comillas' | cat`;
    const argv = buildArgv("claude", claude, "headless", evil);
    expect(argv).toEqual(["claude", "-p", evil]);
  });

  it("si el prompt contiene {model}, no se reemplaza", () => {
    const argv = buildArgv("claude", claude, "headless", "usa la variable {model} aquí", { model: "opus" });
    expect(argv.at(-1)).toBe("usa la variable {model} aquí");
  });

  it("soporta {prompt} dentro de una pieza (--prompt={prompt})", () => {
    const agent: Agent = { ...claude, headless: "tool --prompt={prompt}" };
    expect(buildArgv("tool", agent, "headless", "a b")).toEqual(["tool", "--prompt=a b"]);
  });

  it("falla si la plantilla no tiene {prompt}", () => {
    const agent: Agent = { ...claude, headless: "claude -p" };
    expect(() => buildArgv("claude", agent, "headless", "x")).toThrow(/no contiene \{prompt\}/);
  });

  it("falla si se pide modelo y la plantilla no tiene {model_flag}", () => {
    const agent: Agent = { ...claude, headless: "claude -p {prompt}" };
    expect(() => buildArgv("claude", agent, "headless", "x", { model: "opus" })).toThrow(/no tiene \{model_flag\}/);
  });
});

describe("buildArgv con permisos (llaves)", () => {
  const withKeys: Agent = {
    ...claude,
    headless: "claude -p {model_flag} {permission_flag} {prompt}",
    permissions: { write: "--permission-mode acceptEdits", full: "--permission-mode bypassPermissions" },
  };

  it("sin permiso pedido, {permission_flag} desaparece", () => {
    expect(buildArgv("claude", withKeys, "headless", "hola")).toEqual(["claude", "-p", "hola"]);
  });

  it("con permiso write, se expande con los flags del agente", () => {
    expect(buildArgv("claude", withKeys, "headless", "hola", { permission: "write" })).toEqual([
      "claude", "-p", "--permission-mode", "acceptEdits", "hola",
    ]);
  });

  it("modelo y permiso juntos", () => {
    expect(buildArgv("claude", withKeys, "headless", "hola", { model: "opus", permission: "full" })).toEqual([
      "claude", "-p", "--model", "opus", "--permission-mode", "bypassPermissions", "hola",
    ]);
  });

  it("falla si se necesita un permiso y la plantilla no tiene {permission_flag}", () => {
    expect(() => buildArgv("claude", claude, "headless", "x", { permission: "write" })).toThrow(/no tiene \{permission_flag\}/);
  });

  it("falla si el agente no define ese nivel", () => {
    const noFull: Agent = { ...withKeys, permissions: { write: "--permission-mode acceptEdits" } };
    expect(() => buildArgv("claude", noFull, "headless", "x", { permission: "full" })).toThrow(/permissions\.full/);
  });
});

describe("resolveModel", () => {
  it("el modelo del rol gana sobre el default del agente", () => {
    expect(resolveModel({ agent: "claude", model: "opus" }, { ...claude, default_model: "sonnet" })).toBe("opus");
  });

  it("sin modelo en el rol, usa el default del agente", () => {
    expect(resolveModel({ agent: "claude" }, { ...claude, default_model: "sonnet" })).toBe("sonnet");
  });

  it("sin ninguno, no hay modelo", () => {
    expect(resolveModel({ agent: "claude" }, claude)).toBeUndefined();
  });
});

describe("esfuerzo", () => {
  const withEffort = {
    interactive: "claude {model_flag} {effort_flag} {prompt}",
    headless: "claude -p {model_flag} {effort_flag} {prompt}",
    model_flag: "--model {model}",
    effort_flag: "--effort {effort}",
  };
  const codex = {
    interactive: "codex {effort_flag} {prompt}",
    headless: "codex exec {effort_flag} {prompt}",
    effort_flag: "-c model_reasoning_effort={effort}",
  };

  it("pone el esfuerzo con el flag de cada agente", () => {
    expect(buildArgv("claude", withEffort, "headless", "hola", { model: "opus", effort: "xhigh" })).toEqual([
      "claude", "-p", "--model", "opus", "--effort", "xhigh", "hola",
    ]);
    expect(buildArgv("codex", codex, "headless", "hola", { effort: "high" })).toEqual(["codex", "exec", "-c", "model_reasoning_effort=high", "hola"]);
  });

  it("sin esfuerzo, el hueco desaparece", () => {
    expect(buildArgv("claude", withEffort, "headless", "hola")).toEqual(["claude", "-p", "hola"]);
  });

  it("el de fábrica se ignora si el agente no sabe recibirlo (plantilla vieja u opencode)", () => {
    expect(buildArgv("claude", claude, "headless", "hola", { effort: "high" })).toEqual(["claude", "-p", "hola"]);
  });

  it("uno pedido por ti que no se puede aplicar es error, antes de ejecutar", () => {
    expect(() => buildArgv("claude", claude, "headless", "x", { effort: "high", effortExplicit: true })).toThrow(/no tiene \{effort_flag\}|no define effort_flag/);
  });

  it("un prompt con el texto {effort} no se altera", () => {
    expect(buildArgv("claude", withEffort, "headless", "usa {effort}", { effort: "low" }).at(-1)).toBe("usa {effort}");
  });

  it("resolveEffort: el del rol gana; si no hay, el de fábrica", () => {
    expect(resolveEffort({ agent: "claude", effort: "low" }, "xhigh")).toEqual({ effort: "low", explicit: true });
    expect(resolveEffort({ agent: "claude" }, "xhigh")).toEqual({ effort: "xhigh", explicit: false });
  });
});
