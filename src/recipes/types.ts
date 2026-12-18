// La forma de una receta: lo que nexa sabe de un stack (Laravel, Node, Python...), en un solo archivo.
//
// Una receta es una función pura: mira el proyecto a través de `Project` (solo lectura, solo dentro
// de la carpeta del proyecto) y devuelve datos. No corre comandos, no escribe archivos, no usa la
// red. Así, revisar una receta nueva es revisar los comandos que propone: son los que nexa correrá
// en la máquina de quien la use. recipes.test.ts falla si un archivo de receta importa algo de fuera
// de esta carpeta o usa process, fetch, require o eval.
//
// Agregar un stack = un archivo nuevo en esta carpeta + su lugar en index.ts + sus pruebas.

export type Json = Record<string, unknown>;

// Lo que una receta puede mirar del proyecto. Las rutas son relativas a la raíz y no pueden salir de
// ella: una ruta con ".." o absoluta se trata como si no existiera.
export interface Project {
  has(path: string): boolean;
  json(path: string): Json | null; // null si no existe o no es JSON válido
  text(path: string): string; // "" si no existe
  ignored(path: string): boolean; // ¿git lo ignora? (vale para rutas que todavía no existen)
}

// Lo que una receta aporta a .nexa.yml cuando reconoce su stack.
export interface Contribution {
  label: string; // cómo se te dice qué se reconoció: "Laravel 12", "Vue + Vite (npm)"
  // Las herramientas (Docker, pruebas de navegador) se listan después de los stacks.
  kind?: "stack" | "tool";
  setup?: string[]; // pasos para preparar el worktree, en orden
  envSetup?: string[]; // pasos que arman el .env; van al final del setup (pueden necesitar las dependencias)
  tools?: string[]; // programas que deben estar en tu máquina (para avisarte si faltan)
  build?: string;
  lint?: string; // gana el de la primera receta que lo proponga
  test?: string; // las pruebas de todas las recetas se suman, en orden: servidor && front
  // "phpunit": nexa revisa que estas pruebas no borren tu base de desarrollo y si tienen que correr en
  // Docker (leyendo phpunit.xml y Docker Compose). Eso no es puro, así que lo hace nexa, no la receta.
  testCheck?: "phpunit";
  e2e?: string; // pruebas de navegador: gana el de la primera receta
  testsLookedFor?: string; // qué buscó, para el resumen de init cuando no hay pruebas: "PHPUnit y Pest"
  warnings?: string[];
  // Lo que le falta al stack para que nexa compruebe más (pruebas, lint, navegador), con el task que
  // lo agrega. Solo lo que falta: init se lo recomienda al dev, listo para copiar en `nexa task new`.
  suggest?: Suggestion[];
  // Los programas de esta receta que necesitan el lenguaje del proyecto ("php", "composer",
  // "vendor/bin/"). Si el proyecto tiene un contenedor para él en Docker Compose, los pasos y comandos
  // que empiezan con ellos corren ahí, con {docker}: el mismo PHP que producción, no el de tu máquina.
  containerBins?: string[];
  // Extensiones de PHP que pide el proyecto (y qué paquete pide cada una). nexa revisa si tu PHP las
  // tiene: sin ellas, `composer install` falla en el worktree.
  phpExtensions?: PhpExtension[];
}

export interface Suggestion {
  check: "test" | "lint" | "e2e";
  what: string; // cómo se le dice al dev: "Pruebas del servidor", "Pruebas de navegador"
  // La idea del task: qué agregar y qué cubrir. nexa le agrega al final el comando que debe quedar en
  // .nexa.yml. Sin comillas simples: va entre comillas simples en la terminal.
  task: string;
  command?: string; // lo que quedará en .nexa.yml, por ejemplo "php artisan test"
}

export interface PhpExtension {
  name: string; // como la nombra composer, sin "ext-": "zip", "pdo_sqlite"
  neededBy: string; // "openspout/openspout" o "el proyecto"
}

// Cómo reinstalar las dependencias del stack cuando cambian sus archivos (en el worktree de cada task y
// en el aviso del PR para tu carpeta principal).
export interface Installer {
  files: string[]; // si cambia cualquiera de estos (en la raíz del proyecto)...
  command: (exists: (file: string) => boolean) => string; // ...hay que correr esto
  restart?: boolean; // y reiniciar lo que ya corre (un servidor de desarrollo)
}

export interface Recipe {
  id: string; // corto y único: "laravel", "python"
  // Mira el proyecto y devuelve lo que aporta, o null si no es su stack.
  // Puede faltar: hay stacks de los que nexa solo sabe reinstalar dependencias (Go, Rust, Ruby).
  detect?: (project: Project) => Contribution | null;
  installer?: Installer;
}
