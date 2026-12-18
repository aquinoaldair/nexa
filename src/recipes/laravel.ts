// Laravel: composer + artisan.

import { PHP_BINS, composerExtensions, phpSuggestions, composerLint, composerMajor, composerTest, COMPOSER_INSTALLER, readComposer } from "./php-shared.js";
import type { Recipe } from "./types.js";

export const laravel: Recipe = {
  id: "laravel",
  detect(project) {
    const c = readComposer(project);
    if (!c || !project.has("artisan") || !("laravel/framework" in c.required)) return null;
    const major = composerMajor(project, "laravel/framework", c.required["laravel/framework"]);

    // `php artisan test` existe desde Laravel 7, y lo trae nunomaduro/collision 4 o más nueva.
    // Antes (Laravel 6, collision 3) el comando no existe: se usa PHPUnit o Pest directo.
    const collision = "nunomaduro/collision" in c.all ? composerMajor(project, "nunomaduro/collision", c.all["nunomaduro/collision"]) : undefined;
    const runner = "pestphp/pest" in c.all || "phpunit/phpunit" in c.all;
    const artisanTest = runner && collision !== undefined && collision >= 4;

    const test = composerTest(c, artisanTest);
    const lint = composerLint(c);
    return {
      label: `Laravel${major !== undefined ? ` ${major}` : ""}`,
      setup: ["composer install"],
      // El worktree arma su .env desde .env.example, con su propia llave (necesita vendor/).
      envSetup: project.has(".env.example") ? ["cp .env.example .env", "php artisan key:generate"] : undefined,
      tools: ["php", "composer"],
      test,
      testCheck: "phpunit",
      lint,
      testsLookedFor: "PHPUnit y Pest",
      suggest: phpSuggestions({ laravel: true, test, lint }),
      phpExtensions: composerExtensions(project, c),
      containerBins: PHP_BINS,
    };
  },
  installer: COMPOSER_INSTALLER,
};
