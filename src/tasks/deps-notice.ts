// El aviso de "cambiaron las dependencias" para el PR. Lógica pura, sin ejecutar nada.
//
// nexa vuelve a preparar SU mesa de trabajo cuando cambian los archivos de dependencias, pero tu
// carpeta principal no se entera: al unir el PR llega el código nuevo sin sus librerías, y la app
// falla (por ejemplo "Class ... does not exist"). Este aviso te dice qué instalar después de unir.
//
// No repite el setup de .nexa.yml: ahí puede haber pasos solo para una mesa nueva, como
// `cp .env.example .env` o `php artisan key:generate`, que en tu carpeta borrarían tu .env real.
// Solo pone el instalador de cada ecosistema cuyos archivos cambiaron.

interface Installer {
  files: string[]; // si cambia cualquiera de estos...
  command: (exists: (f: string) => boolean) => string; // ...se corre esto
  restart?: boolean; // si hay que reiniciar lo que ya está corriendo (un servidor de desarrollo)
}

const INSTALLERS: Installer[] = [
  { files: ["composer.json", "composer.lock"], command: () => "composer install" },
  {
    files: ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"],
    command: (exists) =>
      exists("pnpm-lock.yaml") ? "pnpm install" : exists("yarn.lock") ? "yarn install" : exists("package-lock.json") ? "npm ci" : "npm install",
    restart: true,
  },
  { files: ["pubspec.yaml", "pubspec.lock"], command: () => "flutter pub get" },
  {
    files: ["requirements.txt", "pyproject.toml", "poetry.lock"],
    command: (exists) => (exists("poetry.lock") ? "poetry install" : exists("requirements.txt") ? "pip install -r requirements.txt" : "pip install -e ."),
  },
  { files: ["Gemfile", "Gemfile.lock"], command: () => "bundle install" },
  { files: ["go.mod", "go.sum"], command: () => "go mod download" },
  { files: ["Cargo.toml", "Cargo.lock"], command: () => "cargo fetch" },
];

// changed: archivos que cambió el PR (rutas desde la raíz). exists: si un archivo existe en la raíz.
// usesDocker: si los comandos del proyecto corren en Docker (entonces se instala dentro del contenedor).
// Devuelve el pendiente para la "Revisión manual", o null si el PR no cambió dependencias.
export function dependencyNotice(changed: string[], exists: (f: string) => boolean, usesDocker: boolean): string | null {
  const touched = new Set(changed);
  const hits = INSTALLERS.filter((i) => i.files.some((f) => touched.has(f)));
  if (!hits.length) return null;

  const files = hits.flatMap((i) => i.files.filter((f) => touched.has(f)));
  const commands = hits.map((i) => `\`${i.command(exists)}\``);
  const list = commands.length === 1 ? commands[0] : `${commands.slice(0, -1).join(", ")} y ${commands.at(-1)}`;

  let text =
    `Este PR cambia dependencias (${files.map((f) => `\`${f}\``).join(", ")}). ` +
    `Después de unirlo, actualiza tu carpeta principal: ${list}`;
  if (hits.some((i) => i.restart)) text += ", y reinicia el servidor de desarrollo si ya estaba corriendo (por ejemplo `npm run dev`)";
  text += ".";
  if (usesDocker) {
    const first = hits[0].command(exists);
    text += ` Si tu proyecto corre en Docker, ${hits.length === 1 ? "córrelo" : "córrelos"} dentro del contenedor (por ejemplo \`docker compose exec <servicio> ${first}\`).`;
  }
  return text;
}

// ¿Los comandos del proyecto corren en Docker? (como el `docker run …` que arma nexa init)
export function usesDocker(commands: Record<string, string | undefined>): boolean {
  return Object.values(commands).some((c) => c !== undefined && /\bdocker\b/.test(c));
}
