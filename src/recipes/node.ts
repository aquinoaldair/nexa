// JavaScript / TypeScript con npm, pnpm o yarn.

import { readPackage } from "./node-shared.js";
import type { Recipe } from "./types.js";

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

export const node: Recipe = {
  id: "node",
  detect(project) {
    const pkg = readPackage(project);
    if (!pkg) return null;
    const frameworks = FRAMEWORKS.filter(([dep]) => dep in pkg.deps).map(([, label]) => label);
    const { pm, scripts, run } = pkg;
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
      lint: scripts.lint ? run("lint") : undefined,
      // Las pruebas del front (Vitest, Jest…) se suman a las del servidor, no las reemplazan.
      test: scripts.test && !NPM_PLACEHOLDER_TEST.test(scripts.test) ? run("test") : undefined,
      testsLookedFor: "un script test en package.json",
    };
  },
  installer: {
    files: ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"],
    command: (exists) =>
      exists("pnpm-lock.yaml") ? "pnpm install" : exists("yarn.lock") ? "yarn install" : exists("package-lock.json") ? "npm ci" : "npm install",
    restart: true,
  },
};
