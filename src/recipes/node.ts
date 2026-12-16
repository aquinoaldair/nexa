// JavaScript / TypeScript con npm, pnpm o yarn.

import { readPackage, type Package } from "./node-shared.js";
import type { Recipe, Suggestion } from "./types.js";

const FRAMEWORKS: [dep: string, label: string][] = [
  ["next", "Next.js"],
  ["nuxt", "Nuxt"],
  ["react", "React"],
  ["vue", "Vue"],
  ["svelte", "Svelte"],
  ["vite", "Vite"],
];

// npm crea este script de relleno con `npm init`: no es una prueba.
const NPM_PLACEHOLDER_TEST = /no test specified/;

// Los frameworks de interfaz: con ellos hay componentes que probar y páginas que abrir en un navegador.
const UI = ["next", "nuxt", "react", "vue", "svelte"];

function suggestions(pkg: Package, frameworks: string[], has: { test: boolean; lint: boolean }): Suggestion[] {
  const ui = UI.filter((dep) => dep in pkg.deps);
  const web = ui.length > 0 || "vite" in pkg.deps;
  const out: Suggestion[] = [];
  if (!has.test && ui.length) {
    out.push({
      check: "test",
      what: "Pruebas del front",
      task:
        "Agrega pruebas del front con Vitest y Testing Library, con su propia configuración (vitest.config): " +
        "los componentes con lógica, como formularios, validaciones y lo que cambia según lo que hace el usuario. " +
        "Agrega un script test en package.json que las corra una vez (vitest run).",
      command: pkg.run("test"),
    });
  }
  if (!has.lint) {
    const label = frameworks.filter((f) => f !== "Vite").join(" + ") || "JavaScript";
    out.push({
      check: "lint",
      what: "Lint",
      task:
        `Agrega ESLint con la configuración recomendada para ${label} y un script lint en package.json. Corrige ` +
        "lo que marque en todo el proyecto, sin cambiar comportamiento.",
      command: pkg.run("lint"),
    });
  }
  if (web && !("@playwright/test" in pkg.deps) && !("cypress" in pkg.deps)) {
    out.push({
      check: "e2e",
      what: "Pruebas de navegador",
      task:
        "Agrega pruebas de navegador con Playwright: que levanten la app con el código de la carpeta donde se " +
        "corren (webServer en playwright.config) y usen datos solo de prueba. Empieza por el flujo principal de " +
        "punta a punta, como lo haría una persona. Agrega un script e2e en package.json.",
      command: pkg.run("e2e"),
    });
  }
  return out;
}

export const node: Recipe = {
  id: "node",
  detect(project) {
    const pkg = readPackage(project);
    if (!pkg) return null;
    const frameworks = FRAMEWORKS.filter(([dep]) => dep in pkg.deps).map(([, label]) => label);
    const { pm, scripts, run } = pkg;
    const test = scripts.test && !NPM_PLACEHOLDER_TEST.test(scripts.test) ? run("test") : undefined;
    const lint = scripts.lint ? run("lint") : undefined;
    return {
      label: `${frameworks.length ? frameworks.join(" + ") : "Node"} (${pm})`,
      setup: [
        pm === "pnpm"
          ? "pnpm install --frozen-lockfile"
          : pm === "yarn"
            ? "yarn install --frozen-lockfile"
            : project.has("package-lock.json")
              ? "npm ci"
              : "npm install",
      ],
      tools: ["node", pm],
      build: scripts.build ? run("build") : undefined,
      lint,
      // Las pruebas del front (Vitest, Jest…) se suman a las del servidor, no las reemplazan.
      test,
      testsLookedFor: "un script test en package.json",
      suggest: suggestions(pkg, frameworks, { test: !!test, lint: !!lint }),
    };
  },
  installer: {
    files: ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"],
    command: (exists) =>
      exists("pnpm-lock.yaml") ? "pnpm install" : exists("yarn.lock") ? "yarn install" : exists("package-lock.json") ? "npm ci" : "npm install",
    restart: true,
  },
};
