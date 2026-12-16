// Stacks de los que nexa solo sabe reinstalar dependencias: todavía no detecta sus comandos.
// Para enseñarle uno, muévelo a su propio archivo con un `detect` (como python.ts) y sus pruebas.

import type { Recipe } from "./types.js";

export const ruby: Recipe = { id: "ruby", installer: { files: ["Gemfile", "Gemfile.lock"], command: () => "bundle install" } };
export const go: Recipe = { id: "go", installer: { files: ["go.mod", "go.sum"], command: () => "go mod download" } };
export const rust: Recipe = { id: "rust", installer: { files: ["Cargo.toml", "Cargo.lock"], command: () => "cargo fetch" } };
