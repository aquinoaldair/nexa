// Lo que comparten las recetas de PHP (Laravel y PHP a secas).

import type { Json, PhpExtension, Project } from "./types.js";

export const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});

export interface Composer {
  required: Json; // require del composer.json
  all: Json; // require + require-dev
  scripts: Json;
}

export function readComposer(project: Project): Composer | null {
  const c = project.json("composer.json");
  if (!c) return null;
  const required = obj(c.require);
  return { required, all: { ...required, ...obj(c["require-dev"]) }, scripts: obj(c.scripts) };
}

// La versión mayor de un paquete de composer: primero la instalada (composer.lock), si no la pedida.
export function composerMajor(project: Project, name: string, constraint: unknown): number | undefined {
  const lock = project.json("composer.lock");
  const pkgs = [...((lock?.packages as Json[]) ?? []), ...((lock?.["packages-dev"] as Json[]) ?? [])];
  const locked = pkgs.find((p) => p.name === name)?.version;
  const from = typeof locked === "string" ? locked : typeof constraint === "string" ? constraint : "";
  const m = from.match(/(\d+)/)?.[1];
  return m === undefined ? undefined : Number(m);
}

// El comando de pruebas de un proyecto de composer, si trae con qué correrlas.
export function composerTest(c: Composer, artisanTest: boolean): string | undefined {
  if (artisanTest) return "php artisan test";
  if (c.scripts.test) return "composer test";
  if ("pestphp/pest" in c.all) return "vendor/bin/pest";
  if ("phpunit/phpunit" in c.all) return "vendor/bin/phpunit";
  return undefined;
}

// Estilo: el script del proyecto, o Pint si está instalado.
export function composerLint(c: Composer): string | undefined {
  if (c.scripts.lint) return "composer lint";
  if ("laravel/pint" in c.all) return "vendor/bin/pint --test";
  return undefined;
}

export const COMPOSER_INSTALLER = { files: ["composer.json", "composer.lock"], command: () => "composer install" };

// Las extensiones de PHP que pide el proyecto: las de su composer.json y las de cada paquete de
// composer.lock (composer install instala también los de desarrollo). Una por nombre, con el primero
// que la pide.
export function composerExtensions(project: Project, c: Composer): PhpExtension[] {
  const found = new Map<string, string>();
  const add = (reqs: Json, by: string) => {
    for (const key of Object.keys(reqs)) {
      if (key.startsWith("ext-") && !found.has(key.slice(4))) found.set(key.slice(4), by);
    }
  };
  add(c.all, "el proyecto");
  const lock = project.json("composer.lock");
  for (const p of [...((lock?.packages as Json[]) ?? []), ...((lock?.["packages-dev"] as Json[]) ?? [])]) {
    if (typeof p.name === "string") add(obj(p.require), p.name);
  }
  return [...found].map(([name, neededBy]) => ({ name, neededBy }));
}

// Los programas de PHP: lo que corre en el contenedor del proyecto cuando hay uno.
export const PHP_BINS = ["php", "composer", "vendor/bin/"];
