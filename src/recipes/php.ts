// PHP con composer, sin Laravel (de Laravel se encarga laravel.ts).

import { laravel } from "./laravel.js";
import { PHP_BINS, composerExtensions, phpSuggestions, composerLint, composerTest, COMPOSER_INSTALLER, readComposer } from "./php-shared.js";
import type { Recipe } from "./types.js";

export const php: Recipe = {
  id: "php",
  detect(project) {
    const c = readComposer(project);
    if (!c || laravel.detect!(project)) return null;
    const test = composerTest(c, false);
    const lint = composerLint(c);
    return {
      label: "PHP (composer)",
      setup: ["composer install"],
      tools: ["php", "composer"],
      test,
      testCheck: "phpunit",
      lint,
      testsLookedFor: "PHPUnit y Pest",
      suggest: phpSuggestions({ laravel: false, test, lint }),
      phpExtensions: composerExtensions(project, c),
      containerBins: PHP_BINS,
    };
  },
  // El instalador de composer ya lo declara laravel.ts.
};
