// Lo que comparten las recetas que leen package.json (Node y las pruebas de navegador).

import type { Json, Project } from "./types.js";

const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

export type PackageManager = "npm" | "pnpm" | "yarn";

export interface Package {
  pm: PackageManager;
  deps: Json; // dependencies + devDependencies
  scripts: Record<string, string>;
  run: (script: string) => string; // cómo se corre un script: "npm test", "pnpm run build"
}

export function readPackage(project: Project): Package | null {
  const pkg = project.json("package.json");
  if (!pkg) return null;
  // El lockfile delata qué gestor de paquetes usa el proyecto.
  const pm: PackageManager = project.has("pnpm-lock.yaml") ? "pnpm" : project.has("yarn.lock") ? "yarn" : "npm";
  return {
    pm,
    deps: { ...obj(pkg.dependencies), ...obj(pkg.devDependencies) },
    scripts: obj(pkg.scripts) as Record<string, string>,
    run: (s) => (pm === "npm" && s === "test" ? "npm test" : `${pm} run ${s}`),
  };
}

// Pruebas de navegador: el script del proyecto si tiene uno (suele levantar la app antes); si no, el
// comando de la herramienta, que necesita que la app arranque sola.
const E2E_SCRIPTS = ["e2e", "test:e2e", "e2e:test", "test:browser"];

export function browserTests(pkg: Package, tool: string, fallback: string) {
  const script = E2E_SCRIPTS.find((s) => pkg.scripts[s]);
  const e2e = script ? pkg.run(script) : fallback;
  return {
    label: `pruebas de navegador (${tool})`,
    kind: "tool" as const,
    e2e,
    warnings: script
      ? undefined
      : [
          `Encontré ${tool} sin un script e2e en package.json: propongo \`${e2e}\`. Revisa que levante la app ` +
            `sola (en Playwright, con webServer en playwright.config), o escribe tu comando en \`e2e:\` de .nexa.yml.`,
        ],
  };
}
