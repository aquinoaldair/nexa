import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectProject, missingPhpExtensions, type PhpInfo } from "./detect.js";
import type { ComposeConfig } from "./docker-tests.js";

// Un proyecto de prueba con los archivos dados (y un repo git, para saber qué se ignora).
function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "nexa-detect-"));
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

// Por defecto, como si todas las herramientas estuvieran instaladas y no hubiera Docker Compose.
const detect = (files: Record<string, string>, hasTool = (_: string) => true, phpInfo: PhpInfo | null = null) =>
  detectProject(project(files), { hasTool, composeConfig: () => null, phpInfo: () => phpInfo });

const pkg = (scripts: Record<string, string>, devDependencies: Record<string, string> = {}) =>
  JSON.stringify({ scripts, devDependencies });

const composer = (require: Record<string, string>, requireDev: Record<string, string> = {}, scripts = {}) =>
  JSON.stringify({ require, "require-dev": requireDev, scripts });

// Un Laravel como lo crea `laravel new`.
const laravelSkeleton = {
  artisan: "",
  "composer.json": composer(
    { php: "^8.2", "laravel/framework": "^12.0" },
    { "laravel/pint": "^1.13", "nunomaduro/collision": "^8.6", "phpunit/phpunit": "^11.5" },
  ),
  "composer.lock": JSON.stringify({ packages: [{ name: "laravel/framework", version: "v12.55.1" }], "packages-dev": [] }),
  "package.json": pkg({ build: "vite build", dev: "vite" }, { vite: "^6.0" }),
  "package-lock.json": "{}",
  ".env.example": "APP_KEY=\nDB_CONNECTION=sqlite\n",
  ".env": "APP_KEY=base64:secreto\n",
  ".gitignore": ".env\n",
  "phpunit.xml": '<env name="DB_CONNECTION" value="sqlite"/>',
};

describe("detectProject: Laravel", () => {
  it("un Laravel completo queda listo sin tocar nada", () => {
    const d = detect(laravelSkeleton);
    expect(d.stacks).toEqual(["Laravel 12", "Vite (npm)"]);
    expect(d).toMatchObject({
      setup: "composer install && npm ci && cp .env.example .env && php artisan key:generate",
      build: "npm run build",
      lint: "vendor/bin/pint --test",
      test: "php artisan test",
      env: "example",
    });
    expect(d.warnings).toEqual([]);
  });

  it("sin PHPUnit ni Pint no los propone: recomienda el task que agrega cada uno", () => {
    const d = detect({
      ...laravelSkeleton,
      "composer.json": composer({ "laravel/framework": "12.55.1" }),
    });
    expect(d.test).toBeUndefined();
    expect(d.lint).toBeUndefined();
    expect(d.testsLookedFor).toBe("PHPUnit y Pest");
    expect(d.suggestions.map((s) => [s.check, s.what])).toEqual([
      ["test", "Pruebas del servidor"],
      ["e2e", "Pruebas de navegador"], // trae Vite: es una app web
      ["lint", "Formateador"],
    ]);
    expect(d.suggestions[0].task).toContain("SQLite en memoria");
    expect(d.suggestions[0].task).toMatch(/Pon "php artisan test" en test: de \.nexa\.yml/);
    expect(d.suggestions[2].task).toMatch(/Pon "vendor\/bin\/pint --test" en lint: de \.nexa\.yml\.$/);
  });

  it("PHPUnit sin collision: usa vendor/bin/phpunit, porque `php artisan test` no existiría", () => {
    const d = detect({ ...laravelSkeleton, "composer.json": composer({ "laravel/framework": "^11.0" }, { "phpunit/phpunit": "^11" }) });
    expect(d.test).toBe("vendor/bin/phpunit");
  });

  it("Laravel 6 (collision 3): vendor/bin/phpunit, porque `php artisan test` llegó en Laravel 7", () => {
    const d = detect({
      ...laravelSkeleton,
      "composer.json": composer(
        { php: "^7.2", "laravel/framework": "^6.18" },
        { "nunomaduro/collision": "^3.0", "phpunit/phpunit": "^8.0" },
      ),
      "composer.lock": JSON.stringify({
        packages: [{ name: "laravel/framework", version: "v6.20.44" }],
        "packages-dev": [{ name: "nunomaduro/collision", version: "v3.0.1" }],
      }),
    });
    expect(d.stacks[0]).toBe("Laravel 6");
    expect(d.test).toBe("vendor/bin/phpunit");
  });

  it("Laravel con pruebas del front: corre las del servidor y las del front, en ese orden", () => {
    const d = detect({ ...laravelSkeleton, "package.json": pkg({ build: "vite build", test: "vitest run" }, { vitest: "4.0.0" }) });
    expect(d.test).toBe("php artisan test && npm test");
  });

  it("pruebas de navegador: el script e2e del proyecto gana", () => {
    const d = detect({ ...laravelSkeleton, "package.json": pkg({ build: "vite build", e2e: "sh scripts/e2e.sh" }, { "@playwright/test": "1.66.0" }) });
    expect(d.e2e).toBe("npm run e2e");
    expect(d.stacks).toContain("pruebas de navegador (Playwright)");
    expect(d.warnings.join("\n")).not.toContain("Playwright");
  });

  it("pruebas de navegador sin script: el comando de la herramienta, con aviso", () => {
    const pw = detect({ "package.json": pkg({ build: "vite build" }, { "@playwright/test": "1.66.0" }), "package-lock.json": "{}" });
    expect(pw.e2e).toBe("npx playwright test");
    expect(pw.warnings.join("\n")).toContain("webServer");
    const cy = detect({ "pnpm-lock.yaml": "", "package.json": pkg({ "test:e2e": "cypress run" }, { cypress: "13.0.0" }) });
    expect(cy.e2e).toBe("pnpm run test:e2e");
  });

  it("sin Playwright ni Cypress no hay e2e", () => {
    expect(detect(laravelSkeleton).e2e).toBeUndefined();
  });

  it("Pest", () => {
    const d = detect({ "composer.json": composer({ php: "^8.2" }, { "pestphp/pest": "^3" }) });
    expect(d).toMatchObject({ stacks: ["PHP (composer)"], test: "vendor/bin/pest" });
  });

  it("los scripts de composer ganan", () => {
    const d = detect({ "composer.json": composer({}, { "laravel/pint": "^1" }, { test: "phpunit", lint: "pint --test" }) });
    expect(d).toMatchObject({ test: "composer test", lint: "composer lint" });
  });

  it("la versión sale del composer.json si no hay composer.lock", () => {
    const { "composer.lock": _, ...noLock } = laravelSkeleton;
    expect(detect(noLock).stacks[0]).toBe("Laravel 12");
  });

  it("no propone pruebas que borrarían la base de desarrollo", () => {
    const d = detect({ ...laravelSkeleton, ".env.example": "DB_CONNECTION=pgsql\nDB_DATABASE=tienda\n", "phpunit.xml": "<phpunit/>" });
    expect(d.test).toBeUndefined();
    expect(d.warnings.join("\n")).toContain("usarían tu base de desarrollo (tienda)");
    expect(d.testsUnsafe).toBe(true);
    expect(d.suggestions.filter((s) => s.check === "test")).toEqual([]); // hay pruebas: falta arreglarlas, no agregarlas
  });

  it("SQLite en memoria en phpunit.xml: seguro, sin avisos aunque desarrollo use pgsql", () => {
    const d = detect({
      ...laravelSkeleton,
      ".env.example": "DB_CONNECTION=pgsql\nDB_DATABASE=tienda\n",
      "phpunit.xml": '<env name="DB_CONNECTION" value="sqlite"/><env name="DB_DATABASE" value=":memory:"/>',
    });
    expect(d.test).toBe("php artisan test");
    expect(d.warnings).toEqual([]);
  });
});

// Un Laravel con Docker Compose como BinniTaxi: app (construye su imagen y monta la carpeta),
// db (Postgres) y vite (node, también monta la carpeta).
function withCompose(compose: (root: string) => ComposeConfig, files: Record<string, string>, hasTool = (_: string) => true) {
  const root = project(files);
  return detectProject(root, { hasTool, composeConfig: () => compose(root) });
}

const binniCompose = (root: string): ComposeConfig => ({
  name: "binnitaxi",
  networks: { default: { name: "binnitaxi_default" } },
  services: {
    app: {
      build: { context: root },
      volumes: [{ type: "bind", source: root, target: "/var/www/html" }],
      working_dir: "/var/www/html",
      user: "1000:1000",
      environment: { HOME: "/tmp", DB_PASSWORD: "secreto" },
      networks: { default: null },
    },
    db: { image: "postgres:17.4-bookworm", volumes: [{ type: "volume", source: "pg", target: "/var/lib/postgresql/data" }] },
    vite: { image: "node:22", volumes: [{ type: "bind", source: root, target: "/var/www/html" }], networks: { default: null } },
  },
});

const binniFiles = {
  ...laravelSkeleton,
  ".env.example": "DB_CONNECTION=pgsql\nDB_HOST=db\nDB_DATABASE=binnitaxi\n",
  "phpunit.xml": '<env name="DB_HOST" value="db" force="true"/><env name="DB_DATABASE" value="binnitaxi_test" force="true"/>',
};

describe("detectProject: PHP en Docker", () => {
  it("con un servicio de PHP en compose, los comandos de PHP corren en su imagen; cada task con su copia de db", () => {
    const d = withCompose(binniCompose, binniFiles);
    expect(d.docker).toEqual({ image: "binnitaxi-app", workdir: "/var/www/html", services: ["db"], databases: ["binnitaxi_test"] });
    expect(d.dockerService).toEqual({ name: "app", hosts: ["db"] });
    expect(d).toMatchObject({
      setup: "{docker} composer install && npm ci && cp .env.example .env && {docker} php artisan key:generate",
      build: "npm run build", // node en tu máquina: la imagen de PHP no lo trae
      lint: "{docker} vendor/bin/pint --test",
      test: "{docker} php artisan test -d memory_limit=-1",
    });
    expect(d.stacks).toContain("PHP en Docker (app → db)");
    expect(d.warnings).toEqual([]);
  });

  it("nunca copia variables de compose (pueden ser contraseñas)", () => {
    expect(JSON.stringify(withCompose(binniCompose, binniFiles))).not.toContain("secreto");
  });

  it("con la base en compose, la de desarrollo ya no corre peligro: las pruebas usan la copia del task", () => {
    const d = withCompose(binniCompose, { ...binniFiles, "phpunit.xml": '<env name="DB_HOST" value="db"/>' });
    expect(d.test).toBe("{docker} php artisan test -d memory_limit=-1");
    expect(d.docker).toMatchObject({ services: ["db"], databases: ["binnitaxi"] });
    expect(d.warnings.join("\n")).not.toContain("base de desarrollo");
  });

  it("con la base fuera de compose (en tu máquina), el freno sigue: esa sí es la de desarrollo", () => {
    const d = withCompose(binniCompose, {
      ...binniFiles,
      ".env.example": "DB_CONNECTION=pgsql\nDB_HOST=127.0.0.1\nDB_DATABASE=binnitaxi\n",
      "phpunit.xml": "<phpunit/>",
    });
    expect(d.test).toBeUndefined();
    expect(d.warnings.join("\n")).toContain("usarían tu base de desarrollo (binnitaxi)");
  });

  it("como tienda: pruebas con SQLite en memoria → en la imagen, sin red; nginx también monta la carpeta pero no corre PHP", () => {
    const d = withCompose(
      (root) => ({
        name: "tienda-v2",
        services: {
          app: {
            build: { context: root },
            image: "tienda-app:php8.3.14",
            working_dir: "/var/www",
            volumes: [{ type: "bind", source: root, target: "/var/www" }],
            environment: { DB_CONNECTION: "mysql", DB_HOST: "mysql", DB_PASSWORD: "secret" },
          },
          nginx: { image: "nginx:1.25.5-alpine", volumes: [{ type: "bind", source: root, target: "/var/www" }] },
          mysql: { image: "mysql:8.0.36" },
        },
      }),
      { ...binniFiles, "phpunit.xml": '<env name="DB_CONNECTION" value="sqlite" force="true"/><env name="DB_DATABASE" value=":memory:" force="true"/>' },
    );
    expect(d.docker).toEqual({ image: "tienda-app:php8.3.14", workdir: "/var/www" });
    expect(d.test).toBe("{docker} php artisan test -d memory_limit=-1");
    expect(d.stacks).toContain("PHP en Docker (app)");
  });

  it("con PHP en Docker, no hace falta php ni composer en tu máquina (sí Docker), ni sus extensiones", () => {
    const d = withCompose(binniCompose, binniFiles, (t) => !["php", "composer", "docker"].includes(t));
    const all = d.warnings.join("\n");
    expect(all).toContain("No encontré docker en tu máquina");
    expect(all).not.toMatch(/No encontré[^.]*\bphp\b/);
  });

  it("respeta la imagen; con una red con nombre, la copia igual va en la red del task", () => {
    const d = withCompose(
      (root) => ({
        name: "tienda",
        networks: { interna: { name: "tienda_red" } },
        services: {
          web: { image: "mi/php:8.4", volumes: [{ type: "bind", source: root, target: "/app" }], networks: { interna: null } },
          db: { image: "mysql:8.4" },
        },
      }),
      { ...binniFiles, "phpunit.xml": '<env name="DB_HOST" value="db"/><env name="DB_DATABASE" value="t_test"/>' },
    );
    expect(d.docker).toEqual({ image: "mi/php:8.4", workdir: "/app", services: ["db"], databases: ["t_test"] });
  });

  it("si ningún servicio de PHP monta la carpeta, todo en tu máquina; y si las pruebas hablan con Docker, avisa", () => {
    const d = withCompose(
      (root) => ({ name: "x", services: { db: { image: "postgres" }, web: { image: "nginx", volumes: [{ type: "bind", source: root, target: "/srv" }] } } }),
      binniFiles,
    );
    expect(d.docker).toBeUndefined();
    expect(d.test).toBe("php artisan test");
    expect(d.setup).not.toContain("{docker}");
    expect(d.warnings.join("\n")).toContain("no encontré el servicio de PHP que monta esta carpeta");
  });
});


describe("detectProject: JavaScript", () => {
  it("React con npm", () => {
    const d = detect({
      "package.json": pkg({ build: "vite build", lint: "eslint .", test: "vitest" }, { react: "^19", vite: "^6" }),
      "package-lock.json": "{}",
    });
    expect(d).toMatchObject({ stacks: ["React + Vite (npm)"], setup: "npm ci", build: "npm run build", lint: "npm run lint", test: "npm test" });
  });

  it("Vue con pnpm", () => {
    const d = detect({ "package.json": pkg({ test: "vitest" }, { vue: "^3" }), "pnpm-lock.yaml": "" });
    expect(d).toMatchObject({ stacks: ["Vue (pnpm)"], setup: "pnpm install --frozen-lockfile", test: "pnpm run test" });
  });

  it("el test de relleno de `npm init` no cuenta como prueba", () => {
    const d = detect({ "package.json": pkg({ test: 'echo "Error: no test specified" && exit 1' }) });
    expect(d.test).toBeUndefined();
    expect(d.testsLookedFor).toBe("un script test en package.json");
  });

  it("arma el .env desde .env.example", () => {
    const d = detect({ "package.json": pkg({ test: "vitest" }), ".env": "X=1", ".env.example": "X=", ".gitignore": ".env\n" });
    expect(d).toMatchObject({ setup: "npm install && cp .env.example .env", env: "example" });
  });

  it("sin .env.example copia el tuyo, y avisa", () => {
    const d = detect({ "package.json": pkg({ test: "vitest" }), ".env": "X=1", ".gitignore": ".env\n" });
    expect(d).toMatchObject({ setup: 'npm install && cp "$NEXA_REPO_ROOT/.env" .env', env: "copy" });
    expect(d.warnings.join("\n")).toContain("copia tu .env");
  });

  it("no toca un .env que git sí versiona", () => {
    const d = detect({ "package.json": pkg({ test: "vitest" }), ".env": "X=1" });
    expect(d.env).toBeUndefined();
    expect(d.setup).toBe("npm install");
  });
});

describe("detectProject: Flutter y Dart", () => {
  it("Flutter con pruebas", () => {
    const d = detect({ "pubspec.yaml": "name: app\nflutter:\n  uses-material-design: true\n", "test/app_test.dart": "" });
    expect(d).toMatchObject({ stacks: ["Flutter"], setup: "flutter pub get", lint: "flutter analyze", test: "flutter test" });
  });

  it("Flutter sin carpeta test/: no propone `flutter test` (fallaría)", () => {
    const d = detect({ "pubspec.yaml": "name: app\nflutter:\n" });
    expect(d.test).toBeUndefined();
    expect(d.testsLookedFor).toBe("una carpeta test/");
    expect(d.suggestions).toMatchObject([{ check: "test", task: expect.stringContaining('Pon "flutter test" en test:') }]);
  });

  it("Dart sin Flutter", () => {
    const d = detect({ "pubspec.yaml": "name: cli\n", "test/a_test.dart": "" });
    expect(d).toMatchObject({ stacks: ["Dart"], setup: "dart pub get", test: "dart test" });
  });
});

describe("detectProject: extensiones de PHP", () => {
  const conZip = {
    ...laravelSkeleton,
    "composer.json": composer({ php: "^8.3", "laravel/framework": "^12.0", "ext-mbstring": "*" }),
    "composer.lock": JSON.stringify({
      packages: [
        { name: "laravel/framework", version: "v12.1.0", require: { php: "^8.2", "ext-mbstring": "*" } },
        { name: "openspout/openspout", version: "v4.32.0", require: { "ext-zip": "*", "ext-dom": "*" } },
      ],
      "packages-dev": [{ name: "pestphp/pest", version: "v3.0.0", require: { "ext-pdo_sqlite": "*" } }],
    }),
  };

  it("avisa las que faltan, con quién las pide y el paquete de apt", () => {
    const d = detect(conZip, () => true, { version: "8.4", extensions: ["Core", "mbstring", "dom"] });
    const w = d.warnings.find((x) => x.includes("le faltan extensiones"));
    expect(w).toContain("zip (la pide openspout/openspout), pdo_sqlite (la pide pestphp/pest)");
    expect(w).toContain("`sudo apt install php8.4-zip php8.4-sqlite3`");
  });

  it("con todas instaladas no dice nada", () => {
    const d = detect(conZip, () => true, { version: "8.4", extensions: ["mbstring", "zip", "dom", "pdo_sqlite"] });
    expect(d.warnings.join(" ")).not.toMatch(/extensi/);
  });

  it("sin php en tu máquina no revisa extensiones (ya avisa que falta php)", () => {
    const d = detect(conZip, (t) => t !== "php", { version: "8.4", extensions: [] });
    expect(d.warnings.join(" ")).not.toMatch(/extensi/);
  });

  it("los nombres se comparan sin importar mayúsculas, guiones o espacios", () => {
    expect(missingPhpExtensions([{ name: "zend-opcache", neededBy: "x" }], { version: "8.4", extensions: ["Zend OPcache"] })).toBeNull();
  });
});

describe("detectProject: Python", () => {
  it("pip: crea el entorno virtual, instala los requirements y corre pytest y ruff dentro", () => {
    const d = detect({
      "requirements.txt": "flask==3.1.0\n",
      "requirements-dev.txt": "pytest==8.3.4\nruff>=0.8\n",
      ".gitignore": ".venv/\n__pycache__/\n",
    });
    expect(d.stacks).toEqual(["Python (pip)"]);
    expect(d).toMatchObject({
      setup: "python3 -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt",
      test: ".venv/bin/python -m pytest",
      lint: ".venv/bin/python -m ruff check .",
    });
    expect(d.warnings).toEqual([]);
  });

  it("pip: si git no ignora .venv, setup lo ignora (para que el coder no suba el entorno)", () => {
    const d = detect({ "requirements.txt": "pytest\n", ".gitignore": "venv/\n" });
    expect(d.setup).toBe("python3 -m venv .venv && echo '*' > .venv/.gitignore && .venv/bin/pip install -r requirements.txt");
  });

  it("avisa si git no ignora __pycache__/ (el coder podría subirlo)", () => {
    const d = detect({ "requirements.txt": "pytest\n", ".gitignore": ".venv/\n" });
    expect(d.warnings.join(" ")).toMatch(/Git no ignora `__pycache__\/`/);
  });

  it("un test_algo.py suelto sin pytest no es una prueba: avisa que faltan", () => {
    const d = detect({ "requirements.txt": "openai==1.83.0\npytest-cov\n", "test_openai.py": "print('hola')\n" });
    expect(d.test).toBeUndefined();
    expect(d.testsLookedFor).toBe("pytest en las dependencias");
    expect(d.suggestions.map((s) => s.task.match(/Pon "([^"]+)"/)?.[1])).toEqual([".venv/bin/python -m pytest", ".venv/bin/python -m ruff check ."]);
  });

  it("pyproject con extras dev y pip: los instala", () => {
    const d = detect({
      "pyproject.toml": '[project]\nname = "app"\ndependencies = ["httpx"]\n\n[project.optional-dependencies]\ndev = ["pytest>=8"]\n',
      ".gitignore": ".venv\n",
    });
    expect(d.setup).toBe('python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"');
    expect(d.test).toBe(".venv/bin/python -m pytest");
  });

  it("uv: uv sync --locked y uv run", () => {
    const d = detect({
      "pyproject.toml": '[project]\nname = "app"\n\n[dependency-groups]\ndev = ["pytest>=8.3", "ruff"]\n',
      "uv.lock": "version = 1\n",
    });
    expect(d.stacks).toEqual(["Python (uv)"]);
    expect(d).toMatchObject({ setup: "uv sync --locked", test: "uv run pytest", lint: "uv run ruff check ." });
  });

  it("poetry: poetry install y poetry run", () => {
    const d = detect({
      "pyproject.toml": '[tool.poetry]\nname = "app"\n\n[tool.poetry.group.dev.dependencies]\npytest = "^8.0"\n',
      "poetry.lock": "",
    });
    expect(d).toMatchObject({ stacks: ["Python (poetry)"], setup: "poetry install", test: "poetry run pytest" });
  });

  it("Python + front: las pruebas se suman", () => {
    const d = detect({
      "requirements.txt": "pytest\n",
      ".gitignore": ".venv/\n",
      "package.json": pkg({ build: "vite build", test: "vitest run" }, { vite: "^6.0" }),
      "package-lock.json": "{}",
    });
    expect(d.stacks).toEqual(["Python (pip)", "Vite (npm)"]);
    expect(d.test).toBe(".venv/bin/python -m pytest && npm test");
    expect(d.setup).toBe("python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && npm ci");
  });

  it("avisa si falta python3 (o uv) en tu máquina", () => {
    const d = detect({ "pyproject.toml": "[project]\n", "uv.lock": "" }, (t) => t !== "uv");
    expect(d.warnings.join(" ")).toMatch(/No encontré uv en tu máquina/);
  });
});

describe("detectProject: avisos generales", () => {
  it("proyecto no reconocido", () => {
    const d = detect({ "README.md": "hola" });
    expect(d.setup).toBeUndefined();
    expect(d.warnings.join("\n")).toContain("No reconocí el tipo de proyecto: llena los comandos a mano en .nexa.yml.");
    expect(d.suggestions).toMatchObject([{ check: "test", task: expect.stringMatching(/el comando que las corre\.$/) }]);
  });

  it("avisa de las herramientas que faltan en tu máquina, y de Docker", () => {
    const d = detect({ ...laravelSkeleton, "compose.yaml": "" }, (t) => t !== "php" && t !== "composer");
    expect(d.warnings.join("\n")).toContain("No encontré php, composer en tu máquina");
    expect(d.warnings.join("\n")).toContain("aunque el proyecto tenga Docker");
  });
});

describe("detectProject: lo que falta para comprobarlo todo", () => {
  it("React sin pruebas, lint ni navegador: recomienda los tres, en orden (pruebas, navegador, lint)", () => {
    const d = detect({ "package.json": pkg({ build: "vite build" }, { react: "^19.0.0", vite: "^6.0.0" }), "package-lock.json": "{}" });
    expect(d.suggestions.map((s) => s.what)).toEqual(["Pruebas del front", "Pruebas de navegador", "Lint"]);
    expect(d.suggestions[0].task).toContain('Pon "npm test" en test:');
    expect(d.suggestions[1].task).toContain('Pon "npm run e2e" en e2e:');
    expect(d.suggestions[2].task).toContain("recomendada para React");
  });

  it("con Playwright y lint, no los recomienda; un Node sin interfaz no necesita navegador", () => {
    const web = detect({
      "package.json": pkg({ lint: "eslint .", test: "vitest run" }, { vue: "^3.5.0", "@playwright/test": "^1.50.0" }),
    });
    expect(web.suggestions).toEqual([]);
    const cli = detect({ "package.json": pkg({ lint: "eslint ." }, { commander: "^14.0.0" }) });
    expect(cli.suggestions).toEqual([]); // sin framework de interfaz: ni pruebas del front ni navegador
  });

  it("Laravel + Vue: pruebas del servidor y del front son dos tasks; el lint lo recomienda Laravel (Pint), no ESLint", () => {
    const d = detect({
      ...laravelSkeleton,
      "composer.json": composer({ "laravel/framework": "12.55.1" }),
      "package.json": pkg({ build: "vite build" }, { vue: "^3.5.0", vite: "^6.0.0" }),
    });
    expect(d.suggestions.map((s) => s.what)).toEqual(["Pruebas del servidor", "Pruebas del front", "Pruebas de navegador", "Formateador"]);
  });

  it("con PHP en Docker, el comando recomendado ya va con {docker}", () => {
    const d = withCompose(binniCompose, {
      ...binniFiles,
      "composer.json": composer({ "laravel/framework": "12.55.1" }),
    });
    expect(d.suggestions.find((s) => s.check === "test")!.task).toContain('Pon "{docker} php artisan test -d memory_limit=-1" en test:');
    expect(d.suggestions.find((s) => s.check === "lint")!.task).toContain('Pon "{docker} vendor/bin/pint --test" en lint:');
  });

  it("las ideas no llevan comillas simples (van entre comillas simples en la terminal)", () => {
    const all = [
      detect({ ...laravelSkeleton, "composer.json": composer({ "laravel/framework": "12.55.1" }), "package.json": pkg({}, { react: "1" }) }),
      detect({ "composer.json": composer({ "slim/slim": "4.0.0" }) }),
      detect({ "requirements.txt": "flask\n" }),
      detect({ "pubspec.yaml": "name: app\n" }),
      detect({ "README.md": "hola" }),
    ].flatMap((d) => d.suggestions);
    expect(all.length).toBeGreaterThan(8);
    for (const s of all) expect(s.task).not.toContain("'");
  });
});
