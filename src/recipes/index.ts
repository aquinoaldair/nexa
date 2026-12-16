// Todas las recetas que conoce nexa. El orden importa:
//   - setup corre los pasos en este orden (primero el servidor, luego el front);
//   - las pruebas se suman en este orden (`php artisan test && npm test`);
//   - en lint y e2e gana la primera receta que proponga uno.
// Las de herramientas (pruebas de navegador) van después de los stacks.

import { cypress } from "./cypress.js";
import { flutter } from "./flutter.js";
import { laravel } from "./laravel.js";
import { node } from "./node.js";
import { go, ruby, rust } from "./others.js";
import { php } from "./php.js";
import { playwright } from "./playwright.js";
import { python } from "./python.js";
import type { Recipe } from "./types.js";

export const RECIPES: Recipe[] = [laravel, php, python, node, flutter, playwright, cypress, ruby, go, rust];

// Todos los archivos de dependencias que conoce nexa: si cambian, hay que reinstalar.
export const DEPENDENCY_FILES: string[] = RECIPES.flatMap((r) => r.installer?.files ?? []);
