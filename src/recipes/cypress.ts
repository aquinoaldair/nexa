// Pruebas de navegador con Cypress.

import { browserTests, readPackage } from "./node-shared.js";
import type { Recipe } from "./types.js";

export const cypress: Recipe = {
  id: "cypress",
  detect(project) {
    const pkg = readPackage(project);
    // Si el proyecto también tiene Playwright, las pruebas de navegador son las de Playwright.
    if (!pkg || !("cypress" in pkg.deps) || "@playwright/test" in pkg.deps) return null;
    return browserTests(pkg, "Cypress", "npx cypress run");
  },
};
