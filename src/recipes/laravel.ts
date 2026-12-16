// Laravel: composer + artisan.

import { composerLint, composerMajor, composerTest, COMPOSER_INSTALLER, readComposer } from "./php-shared.js";
import type { Recipe } from "./types.js";

export const laravel: Recipe = {
  id: "laravel",
  detect(project) {
    const c = readComposer(project);
    if (!c || !project.has("artisan") || !("laravel/framework" in c.required)) return null;
    const major = composerMajor(project, "laravel/framework", c.required["laravel/framework"]);

    // `php artisan test` necesita nunomaduro/collision además de PHPUnit o Pest.
    const runner = "pestphp/pest" in c.all || "phpunit/phpunit" in c.all;
    const artisanTest = runner && "nunomaduro/collision" in c.all;

    return {
      label: `Laravel${major !== undefined ? ` ${major}` : ""}`,
      setup: ["composer install"],
      // La mesa arma su .env desde .env.example, con su propia llave (necesita vendor/).
      envSetup: project.has(".env.example") ? ["cp .env.example .env", "php artisan key:generate"] : undefined,
      tools: ["php", "composer"],
      test: composerTest(c, artisanTest),
      testCheck: "phpunit",
      lint: composerLint(c),
      testsLookedFor: "PHPUnit ni Pest",
    };
  },
  installer: COMPOSER_INSTALLER,
};
