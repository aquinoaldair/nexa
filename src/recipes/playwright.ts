// Pruebas de navegador con Playwright.

import { browserTests, readPackage } from "./node-shared.js";
import type { Recipe } from "./types.js";

export const playwright: Recipe = {
  id: "playwright",
  detect(project) {
    const pkg = readPackage(project);
    if (!pkg || !("@playwright/test" in pkg.deps)) return null;
    return browserTests(pkg, "Playwright", "npx playwright test");
  },
};
