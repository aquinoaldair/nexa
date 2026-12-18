// Python con pip, uv o poetry.
//
// El worktree de cada task no trae entorno virtual (no está en git): setup lo crea, y los comandos corren
// dentro de él. Solo propone pruebas con pytest declarado en las dependencias: un `test_algo.py`
// suelto puede ser un script que llama a un servicio de verdad, no una prueba.

import type { Project, Recipe, Suggestion } from "./types.js";

// Archivos de requirements que se instalan en el worktree, si existen (los de desarrollo traen pytest).
const REQUIREMENTS = [
  "requirements.txt",
  "requirements-dev.txt",
  "requirements_dev.txt",
  "dev-requirements.txt",
  "requirements-test.txt",
  "test-requirements.txt",
];

type Manager = "uv" | "poetry" | "pip";

function manager(project: Project): Manager {
  if (project.has("uv.lock")) return "uv";
  if (project.has("poetry.lock") || /^\[tool\.poetry\]/m.test(project.text("pyproject.toml"))) return "poetry";
  return "pip";
}

// ¿El proyecto declara este paquete? (en pyproject.toml o en algún requirements)
function declares(project: Project, name: string): boolean {
  const re = new RegExp(`(^|[\\s"',\\[])${name}(?=$|[\\s"',\\]\\[<>=!~;])`, "im");
  return [project.text("pyproject.toml"), ...REQUIREMENTS.map((f) => project.text(f))].some((t) => re.test(t));
}

export const python: Recipe = {
  id: "python",
  detect(project) {
    const reqs = REQUIREMENTS.filter((f) => project.has(f));
    if (!project.has("pyproject.toml") && !reqs.length) return null;
    const pm = manager(project);

    let setup: string[];
    let run: (cmd: string) => string; // cómo se corre un programa del entorno virtual
    if (pm === "uv") {
      setup = ["uv sync --locked"]; // como `npm ci`: falla si uv.lock no está al día con pyproject.toml
      run = (cmd) => `uv run ${cmd}`;
    } else if (pm === "poetry") {
      setup = ["poetry install"];
      run = (cmd) => `poetry run ${cmd}`;
    } else {
      const install = reqs.length
        ? reqs.map((f) => `-r ${f}`).join(" ")
        : /^\s*dev\s*=\s*\[/m.test(project.text("pyproject.toml"))
          ? '-e ".[dev]"'
          : "-e .";
      setup = ["python3 -m venv .venv"];
      // Que git ignore el entorno virtual, para que el coder no lo suba en un commit (lo mismo que
      // hace `python -m venv` desde Python 3.13).
      if (!project.ignored(".venv/")) setup.push("echo '*' > .venv/.gitignore");
      setup.push(`.venv/bin/pip install ${install}`);
      run = (cmd) => `.venv/bin/python -m ${cmd}`;
    }

    const test = declares(project, "pytest") ? run("pytest") : undefined;
    const lint = declares(project, "ruff") ? run("ruff check .") : undefined;
    const suggest: Suggestion[] = [];
    if (!test) {
      suggest.push({
        check: "test",
        what: "Pruebas",
        task:
          "Agrega pruebas automáticas con pytest (en las dependencias de desarrollo): las funciones y flujos " +
          "principales, con sus casos normales y de error.",
        command: run("pytest"),
      });
    }
    if (!lint) {
      suggest.push({
        check: "lint",
        what: "Lint",
        task:
          "Agrega Ruff a las dependencias de desarrollo, con su configuración en pyproject.toml, y corrige lo que " +
          "marque en todo el proyecto, sin cambiar comportamiento.",
        command: run("ruff check ."),
      });
    }
    return {
      label: `Python (${pm})`,
      setup,
      tools: [pm === "pip" ? "python3" : pm],
      test,
      lint,
      suggest,
      testsLookedFor: "pytest en las dependencias",
      // Python escribe __pycache__/ al correr las pruebas: si git no lo ignora, el coder podría subirlo.
      warnings: project.ignored("__pycache__/")
        ? undefined
        : ["Git no ignora `__pycache__/`: agrégalo a tu .gitignore, para que lo que Python genera al correr las pruebas no termine en un commit."],
    };
  },
  installer: {
    files: ["pyproject.toml", "uv.lock", "poetry.lock", ...REQUIREMENTS],
    command: (exists) =>
      exists("uv.lock")
        ? "uv sync"
        : exists("poetry.lock")
          ? "poetry install"
          : exists("requirements.txt")
            ? "pip install -r requirements.txt"
            : "pip install -e .",
  },
};
