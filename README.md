# nexa

Mini framework personal para **planear y ejecutar tasks de programación con agentes de IA**, usando solo **git y GitHub**.

Le das una idea; nexa te entrevista, escribe un plano con criterios de aceptación, abre un issue, deja que una IA programe en una carpeta aparte, revisa el trabajo con reglas fijas y con un inspector de IA, y abre un Pull Request. **Tú solo decides si lo unes.**

Funciona con cualquier agente de línea de comandos: Claude Code, Codex u opencode. Se puede usar en cualquier repo.

---

## La idea en una analogía: una obra de construcción

| En la obra | En nexa | Comando |
|---|---|---|
| El cliente explica lo que quiere | Tú le cuentas tu idea a un **entrevistador** (IA) | `nexa task new` |
| El arquitecto dibuja el **plano** | Un **dibujante** (IA) escribe el plano con criterios de aceptación | `nexa task new` |
| Una ventanilla revisa que el plano esté completo | `check-spec` revisa el plano con reglas fijas, sin IA | automático |
| Se abre el encargo y se prepara una mesa de trabajo | Issue en GitHub, rama y carpeta aparte (*worktree*) | `nexa task open` |
| El trabajador construye | El **coder** (IA) programa y hace commits | `nexa task run` |
| Control de calidad interno | `task check`: orden, commits, choques y pruebas, sin IA | automático |
| Inspector externo | El **reviewer** (IA, en una sesión nueva) compara contra el plano | automático |
| Se entrega al cliente | Pull Request con el reporte de las revisiones | automático |
| El cliente firma de recibido | **Tú** unes el PR y el issue se cierra solo | GitHub |

Si el control de calidad o el inspector dicen que no, el coder recibe la lista exacta de qué corregir y lo intenta de nuevo, hasta 5 veces.

---

## El ciclo en 3 comandos

```bash
nexa task new "poder restar un gol cuando se marcó por error" --slug restar-goles
#  → entrevista contigo (interactiva) → plano en .nexa/drafts/restar-goles/spec.md

nexa task open restar-goles
#  → issue #3, rama task/3-restar-goles, mesa en ../<repo>-tasks/3-restar-goles/

nexa task run 3
#  → la IA programa, nexa revisa, corrige si hace falta y abre el PR
```

Así se ve una corrida real:

```
Task #3: Agregar `removeGoal` para restar un gol marcado por error
  Coder:  claude (hasta 15 min por intento, máximo 5 intentos)

Intento 1/5
  ▶ Coder programando...                     (28s)
  Control de calidad
    ✓ Es un task             #3 (task/3-restar-goles)
    ✓ Mesa ordenada          todo está en commits
    ✓ Hay trabajo            2 archivos cambiados
    ✓ Commits convencionales 2 commits
    ✓ Encaja con la obra     se une a origin/main sin choques
    ✓ test                   npm test · 0.4s
  Inspector (claude)
    ✓ CA-1   src/score.js:19-21 y el test '#3 CA-1: …'
    …
    ✓ CA-9   …
    ✓ PASA · commit 1c34fbf
  Publicar
  ✓ PR creado: feat: agregar `removeGoal` para restar un gol marcado por error

✓ ENTREGADO en 1 intento · https://github.com/<tú>/<repo>/pull/4
```

---

## Requisitos

- **Node.js 22** o más nuevo.
- **git 2.38** o más nuevo (usa `git merge-tree --write-tree` para probar choques sin tocar tus archivos).
- **GitHub CLI (`gh`)** con sesión iniciada (`gh auth login`) en la cuenta dueña de los repos.
- Al menos un **agente de IA** instalado y con sesión: `claude`, `codex` u `opencode`.

## Instalación

nexa se instala como un clon de git **parado en una versión publicada**, en una carpeta solo para eso:

```bash
git clone https://github.com/aquinoaldair/nexa.git ~/.local/share/nexa
cd ~/.local/share/nexa
git checkout "$(git tag --list 'v*' --sort=-v:refname | head -1)"   # la versión más nueva
npm ci
npm run build
npm link          # deja el comando `nexa` disponible en toda la máquina

nexa --version
nexa agents test  # comprueba que tus agentes responden (llamada real a la IA)
```

### Actualizar

```bash
nexa update --check   # ¿hay una versión nueva? muestra qué cambió, sin tocar nada
nexa update           # cambia a la versión nueva; si algo falla, regresa sola a la de antes
```

Las versiones y sus cambios están en [CHANGELOG.md](CHANGELOG.md).

### Si además programas nexa

Usa **otra** carpeta para programar: `nexa update` se niega a tocar una copia que está en una rama o tiene cambios sin commit. Para probar tus cambios sin perder la versión publicada, un alias:

```bash
git clone https://github.com/aquinoaldair/nexa.git ~/personal/nexa
cd ~/personal/nexa && npm ci && npm run build
echo 'alias nexa-dev="node $HOME/personal/nexa/dist/cli.js"' >> ~/.zshrc
```

`nexa` es la versión publicada; `nexa-dev`, la que estás programando.

## Usarlo en un proyecto

```bash
cd ~/mi-proyecto           # debe ser un repo git, con su remoto en GitHub
nexa init                  # reconoce el stack, crea .nexa.yml y agrega .nexa/ al .gitignore
git add .nexa.yml .gitignore && git commit -m "chore: configuración de nexa" && git push
```

La primera vez, `nexa init` también crea la configuración global en `~/.config/nexa/config.yml`.

### Conectar y listo: las recetas por stack

`nexa init` funciona como una computadora que reconoce una impresora: mira el proyecto, sabe qué stack es y escribe los comandos que ese stack necesita. No eliges nada de una lista.

```
$ nexa init
+ Creado .nexa.yml  (detectado: Laravel 12 + Vite (npm) + pruebas en Docker (app → db))

Comprobar el comando de pruebas:
  docker run --rm --network binnitaxi_default -v "$PWD":/var/www/html … binnitaxi-app php artisan test
  ¿Corro las pruebas una vez para comprobarlo? [S/n]
  ✓ Las pruebas pasan (0.8s)
```

| Stack | Cómo lo reconoce | Qué propone |
|---|---|---|
| Laravel | `artisan` + `laravel/framework` | `composer install`; `.env` desde `.env.example` + `php artisan key:generate`; `php artisan test` si hay PHPUnit o Pest y collision; Pint como lint si está instalado |
| PHP | `composer.json` | `composer install`; `composer test`/`composer lint` si existen, si no `vendor/bin/pest` o `vendor/bin/phpunit` |
| JavaScript / TypeScript | `package.json` (React, Vue, Next.js, Nuxt, Svelte, Vite) | instalar con el gestor de su lockfile (npm, pnpm, yarn); los scripts `build`, `lint` y `test` (no el `test` de relleno de `npm init`) |
| Flutter / Dart | `pubspec.yaml` | `pub get`, `analyze`; `test` solo si hay carpeta `test/` |

Reglas de las recetas:

- **Solo propone lo que existe.** Si no hay con qué correr pruebas, `test` queda comentado en vez de un comando que fallaría siempre.
- **Tu `.env` real no llega a la mesa** si hay un `.env.example`: la mesa arma el suyo desde el ejemplo.
- **Te avisa lo que falta:** pruebas, herramientas que no están en tu máquina.
- **Nunca propone pruebas que borrarían tu base de desarrollo.** Si `phpunit.xml` no le da a las pruebas una base propia (la misma `DB_DATABASE` que `.env.example`), deja `test` comentado y te dice cómo arreglarlo: `RefreshDatabase` vacía la base que usan las pruebas.
- **Al final comprueba el comando:** te ofrece correr las pruebas una vez. Lo que da confianza no es haber detectado el comando, sino verlo funcionar.
- **Proyecto sin pruebas:** haz que el primer task las agregue y que ese mismo task ponga `test:` en `.nexa.yml`. La revisión lee el `.nexa.yml` del task, así que las pruebas nuevas se corren desde ese primer PR.

Todo se puede cambiar a mano en `.nexa.yml`; `nexa init --force` lo vuelve a generar.

#### Pruebas en Docker

Si las pruebas hablan con un servicio de Docker Compose (por ejemplo `DB_HOST=db` en `phpunit.xml`), solo pueden correr dentro de esa red. Entonces `nexa init` lee la configuración final de Docker (`docker compose config`) y arma el comando con el servicio que monta tu carpeta (`app`): su imagen, su red, su carpeta de trabajo, su usuario y su `HOME`. También pasa si no tienes `php` en tu máquina.

```yaml
test: "docker run --rm --network binnitaxi_default -v \"$PWD\":/var/www/html -w /var/www/html -u \"$(id -u):$(id -g)\" -e HOME=/tmp binnitaxi-app php artisan test"
```

- **`-v "$PWD"` monta la carpeta desde donde se corre:** en la mesa de un task prueba el código de esa mesa, no el de tu carpeta principal. Las pruebas usan los servicios (la base) que ya tienes encendidos.
- **Necesita** la imagen construida (`docker compose build app`) y los servicios encendidos (`docker compose up -d`). Si falta algo, `init` te dice qué.
- **Corre `nexa init` en tu carpeta principal:** el nombre de la red y de la imagen sale del nombre de esa carpeta.
- **De compose solo se copian nombres y `HOME`**, nunca otras variables: pueden traer contraseñas de tu `.env`, y `.nexa.yml` va en git.
- **Limitación:** dos tasks probando al mismo tiempo comparten la base de pruebas y se pueden pisar.

**Recomendado:** en GitHub, en Settings → General → Pull Requests, deja solo **"Squash and merge"**, con *Default commit message* = *Pull request title*. Así cada task entra a `main` como **un solo commit**, con el título convencional que escribe nexa.

---

### Proyectos Laravel: qué necesitan para ser compatibles

**Lo de cualquier proyecto Laravel:**

| Qué necesita | Para qué | Si falta |
|---|---|---|
| Repo git con su remoto en GitHub, y `main` al día | Los tasks salen de `origin/main`; son Issues y PRs | nexa no arranca |
| PHP, Composer y Node en tu máquina (mismas versiones que el proyecto) | `setup` prepara la mesa de cada task en tu máquina (`composer install`, `npm ci`) | `init` avisa; el setup falla |
| Pruebas con Pest, o PHPUnit, más `nunomaduro/collision` | Sin pruebas, nexa solo tiene la opinión del revisor; collision hace que exista `php artisan test` | `init` avisa y deja `test` comentado |
| `mockery/mockery` en `require-dev` | Laravel lo necesita en las pruebas | Todas fallan con "Class Mockery not found" |
| Una base solo para pruebas: otra `DB_DATABASE` en `phpunit.xml` (con `force="true"`), o SQLite en memoria | `RefreshDatabase` vacía la base que usan las pruebas | `init` no propone `test` y dice cómo arreglarlo |
| Esa base de pruebas creada (por ejemplo `createdb … app_test`) | nexa no la crea | La comprobación de `init` falla y muestra el error |
| `.env.example` completo | El `.env` de cada mesa se arma desde ahí (más `php artisan key:generate`) | Las pruebas fallan por variables que faltan |
| Las pruebas pasan hoy en `main` | Si ya fallan, nexa cree que el coder rompió algo | Cada intento termina en "falla check: test" |

**Además, si usa Docker Compose:**

| Qué necesita | Para qué | Si falta |
|---|---|---|
| Un servicio que monte la carpeta del proyecto (`volumes: - .:/var/www/html`) | De ahí salen la imagen, la red y la carpeta de trabajo del comando de pruebas | `init` avisa; escribes `test` a mano |
| `DB_HOST` (u otro `*_HOST`) = el nombre de un servicio (`db`) | Así sabe que las pruebas solo pueden correr dentro de Docker | Las pruebas se corren en tu máquina |
| La imagen construida y los servicios encendidos | Las pruebas usan la base que ya tienes encendida | `init` dice qué correr (`docker compose build`, `up -d`) |
| Correr `nexa init` en tu carpeta principal | El nombre de la red y de la imagen sale del nombre de esa carpeta | El comando apunta a otra red |

**Qué tan probado está:**

| Tipo de proyecto | Estado |
|---|---|
| Docker Compose propio, PostgreSQL, PHP en tu máquina | ✓ Probado de punta a punta |
| Sin Docker (SQLite o una base local) | Debería funcionar; sin probar |
| MySQL / MariaDB | Debería funcionar; probado solo con un compose falso |
| Laravel Sail | Sin probar |
| Solo Docker, sin PHP en tu máquina | ✗ Todavía no: `setup` corre en tu máquina |
| `Dockerfile` sin Compose, o una imagen que copia el código adentro | ✗ Escribes `test` a mano |

## Comandos

### Tasks

| Comando | Qué hace | ¿Usa IA? |
|---|---|---|
| `nexa task new "<idea>" [--slug <nombre>]` | Entrevista interactiva, luego el dibujante escribe el plano y `check-spec` lo revisa (con hasta 2 correcciones automáticas). Deja un borrador en `.nexa/drafts/<nombre>/`. | Sí |
| `nexa task new … --reuse-interview` | Rehace el plano a partir de una entrevista ya guardada, sin repetirla. | Sí |
| `nexa task new … --force` | Reemplaza un borrador que ya existe con ese nombre. | Sí |
| `nexa task open <nombre>` | Revisa todo **antes** de tocar GitHub. Después crea el issue, la rama `task/<n>-<nombre>` y la mesa de trabajo, archiva el plano en `specs/<n>-<nombre>/`, hace push, borra el borrador y prepara la mesa con `commands.setup`. | No |
| `nexa task setup` | Corre `commands.setup` a mano dentro de la mesa: para una mesa creada antes de configurarlo o para repararla. | No |
| `nexa task check [--json]` | Control de calidad dentro de la mesa de trabajo (ver abajo). Rápido; córrelo las veces que quieras. | No |
| `nexa task submit` | `task check`, luego el inspector y, si pasa, push del commit revisado y PR (o actualiza el PR si ya existe). | Sí |
| `nexa task run <n>` | Todo el ciclo: coder → check → inspector → PR, con hasta 5 intentos. Se puede correr desde el repo o desde cualquier mesa de trabajo. Cada intento queda en el historial. | Sí |
| `nexa task history [--json]` | Resumen del historial de `task run` en este repo: intentos para entregar, qué falla más, cuánto tarda y cuántas entregas no tocaron pruebas (ver abajo). | No |

### Utilidades

| Comando | Qué hace |
|---|---|
| `nexa init [--force]` | Crea `.nexa.yml` en el repo actual (y la config global si no existe). |
| `nexa config [--json]` | Muestra la configuración final, ya combinada, y de qué archivos salió. |
| `nexa check-spec <archivo> [--json]` | Revisa que un plano tenga todas sus partes. Sale con código 1 si se rechaza. |
| `nexa agents list` | Lista los agentes y qué rol usa cada uno. |
| `nexa agents preview <rol> [prompt]` | Muestra el comando exacto que se ejecutaría para un rol, sin ejecutarlo. |
| `nexa agents test [agentes…]` | Pide a cada agente que responda "OK", para comprobar que funciona. |
| `nexa update [--check]` | Cambia esta instalación a la última versión publicada y muestra qué cambió. Si algo falla, regresa sola a la versión de antes. Con `--check` solo avisa. |

### Qué revisa `task check`

| Revisión | La pregunta |
|---|---|
| Es un task | ¿Estás en una rama `task/<n>-<nombre>`? |
| Mesa ordenada | ¿Todo está en commits? Lo que no tiene commit no llegaría al PR. |
| Hay trabajo | ¿Hay cambios de código, además del plano? |
| Commits convencionales | ¿Todos los mensajes cumplen `tipo(tema): descripción`? |
| Encaja con la obra | ¿Se puede unir a `origin/<base>` sin choques? Se prueba en memoria. |
| setup | Si cambiaron los archivos de dependencias (o nunca se preparó la mesa), vuelve a correr `commands.setup`. Si no, se salta. |
| build / lint / test | ¿Pasan los comandos de `.nexa.yml`? Solo se corren si todo lo anterior pasó. |

El veredicto se guarda atado al commit exacto (`.nexa/check/<sha>.json`): si cambias una línea, hay que revisar de nuevo.

### El historial de `task run`

Como la bitácora de un jefe de obra: cada intento de `task run` deja una línea en `.nexa/historial.jsonl` del repo principal, así sobrevive cuando borras la mesa. Sirve para mejorar nexa y tus planos con datos, no con impresiones.

Cada línea guarda el task, el número de intento, el coder (agente y modelo), cómo terminó (`entregado`, `falla_check`, `no_pasa`, `tiempo` o `error`), los segundos del coder y del inspector, el tamaño del cambio contra la base (sin `specs/`), qué revisiones o criterios fallaron y, si se entregó, el PR.

```
$ nexa task history
  Corridas: 6 · entregadas 4 · agotadas 1 · detenidas 1
  Intentos para entregar: promedio 2.3 (1, 2, 2, 4)
  Tiempo para entregar:   mediana 14m 10s
  Entregas sin archivos de prueba: 1 de 4

  Lo que más hace fallar un intento
      5 × task check: test
      3 × revisor: criterio sin cumplir
```

- **Solo vive en tu máquina:** nada sale a internet.
- **Los archivos de prueba se reconocen por el nombre** (`*.test.ts`, `*Test.php`, `*_test.dart`, `tests/`…). Es una aproximación.
- **No mide tokens ni costo:** los agentes corren en modo texto y no lo reportan.

---

## Configuración

Hay dos archivos, y el del proyecto gana sobre el global:

| Archivo | Dónde | ¿Va en git? | Para qué |
|---|---|---|---|
| Global | `~/.config/nexa/config.yml` | No | Cómo invocar cada agente y qué agente usa cada rol en tu máquina |
| Proyecto | `.nexa.yml` en la raíz del repo | Sí | Rama base, comandos de prueba, límites y roles solo para ese proyecto |

### Roles

| Rol | Trabajo | Modo | Llave |
|---|---|---|---|
| `planner` | Te entrevista | interactivo | (tú apruebas en la conversación) |
| `spec_writer` | Escribe el plano | headless | `write` |
| `coder` | Programa | headless | `full` |
| `reviewer` | Revisa contra el plano | headless | `write` |

Por defecto **los 4 roles usan `claude`**. El reviewer puede ser el mismo agente que el coder: corre en una sesión nueva, sin ver el razonamiento del coder, así que revisa con ojos frescos.

Las **llaves** (permisos) las fija nexa por rol, no la config, para que un error en un archivo no le dé a un rol más permisos de los que necesita:

- `write`: leer el proyecto y escribir archivos.
- `full`: además, correr comandos sin pedir permiso.

### Ejemplo: usar codex en todo, y un modelo específico para el inspector

`~/.config/nexa/config.yml`:

```yaml
roles:
  planner: { agent: codex }
  spec_writer: { agent: codex }
  coder: { agent: codex }
  reviewer: { agent: codex, model: gpt-5 }
```

### Ejemplo de `.nexa.yml`

```yaml
base_branch: main

commands:
  setup: "npm ci"
  build: "npm run build"
  lint: "npm run lint"
  test: "npm test"

# Hasta cuánto puede trabajar el coder en un intento antes de que nexa lo corte.
# Es una red de seguridad, no lo que se espera que tarde. Por defecto: 15.
limits:
  coder_minutes: 25

# Solo en este proyecto (cada rol se reemplaza completo):
# roles:
#   coder: { agent: claude, model: opus }
```

### Preparar la mesa: `commands.setup`

La mesa de trabajo de cada task es un `git worktree`: **solo trae lo que está en git**. Las dependencias instaladas (`node_modules/`, `vendor/`…) y archivos como `.env` no llegan, y sin ellos las pruebas fallan por algo que no es culpa del coder. `setup` es el comando que los trae:

| Stack | `setup` típico |
|---|---|
| React / Vue | `npm ci` (o `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`) |
| Laravel | `composer install && npm ci && cp .env.example .env && php artisan key:generate` |
| Flutter | `flutter pub get` |

- **Cuándo corre:** al final de `task open`, antes del primer intento de `task run` si la mesa no está lista, y en `task check` cuando cambian los archivos de dependencias (`package.json`, `composer.lock`, `pubspec.yaml`…). A mano: `nexa task setup`.
- **`$NEXA_REPO_ROOT`** es tu carpeta principal, para copiar desde ahí lo que git no trae.
- Si setup deja archivos que git no ignora, falla y te dice cuáles: agrégalos a `.gitignore`.
- `nexa init` lo propone según el stack (ver [las recetas por stack](#conectar-y-listo-las-recetas-por-stack)).

> **Ojo con el `.env`:** copiar el tuyo (`cp "$NEXA_REPO_ROOT/.env" .env`) trae tus secretos locales a la mesa, donde la IA trabaja con la llave `full` (puede correr comandos). Por eso `nexa init` arma el `.env` desde `.env.example` cuando existe, y solo copia el tuyo si no hay ejemplo. Para las pruebas, mejor valores falsos; en Laravel, por ejemplo, una base SQLite en memoria.

### Agregar otro agente

Cada agente es una plantilla de comando con huecos:

```yaml
agents:
  mi-agente:
    interactive: "mi-agente {model_flag} {prompt}"
    headless: "mi-agente run {model_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"
    default_model: rapido          # opcional
    permissions:
      write: "--allow-edits"
      full: "--allow-all"
```

- `{prompt}` se inserta como **un solo argumento**, sin pasar por una terminal: el texto de la IA nunca se interpreta como comando.
- `{model_flag}` y `{permission_flag}` desaparecen si no aplican.
- Revisa el resultado con `nexa agents preview coder`.

---

## El plano (spec)

Es el contrato del task. Tiene encabezados en español:

```markdown
# Agregar `removeGoal` para restar un gol marcado por error

## Problema
## Qué debe hacer
## Criterios de aceptación

### CA-1 — Restar al local
- Dado un marcador 1-0
- Cuando se llama a `removeGoal(score, "local")`
- Entonces el marcador queda 0-0

## Fuera de alcance
## Contexto del código        (recomendada)
## Supuestos                  (recomendada)
```

`nexa check-spec` rechaza un plano sin secciones obligatorias, sin criterios, o con un criterio sin `Dado`, `Cuando` o `Entonces`. También avisa de frases vagas en "Entonces", como "funciona correctamente". En `examples/` hay un plano aprobado y uno rechazado.

---

## Qué crea nexa y dónde

```
mi-proyecto/
├── .nexa.yml                       ← configuración del proyecto (en git)
├── .nexa/                          ← borradores, logs y veredictos (ignorado por git)
│   ├── drafts/<nombre>/            ← entrevista.md y spec.md antes de task open
│   ├── check/                      ← veredictos de task check y logs de las pruebas
│   ├── setup/  setup.json          ← log de setup y la huella de las dependencias (en cada mesa)
│   ├── review/                     ← cambios preparados y formularios del inspector
│   ├── run/                        ← salida de cada intento del coder
│   └── historial.jsonl             ← una línea por intento de task run (en el repo principal)
└── specs/<n>-<nombre>/             ← el plano archivado (en la rama del task)

mi-proyecto-tasks/                  ← mesas de trabajo, AL LADO del repo
└── <n>-<nombre>/                   ← una carpeta (worktree) por task, en su rama
```

---

## Reglas de seguridad: lo que nexa nunca hace

- **Nunca une un PR.** Esa decisión es tuya.
- **Nunca usa `--force`.** Si GitHub tiene commits que tú no, se detiene.
- **Solo publica el commit que se revisó.** Si hubo commits durante la revisión, se detiene.
- **No deja que el coder cambie el plano.** Si lo modifica, `task run` se detiene en el acto.
- **El inspector solo mira.** Si modifica un archivo o hace un commit, su revisión se anula, y nexa no deshace nada por su cuenta.
- **No deja issues huérfanos.** `task open` revisa todo antes de crear el issue; si algo falla después, te dice qué quedó hecho y cómo deshacerlo.
- **No deja procesos huérfanos.** Cada agente headless corre en su propio grupo de procesos, y nexa lo termina completo al acabarse el tiempo, al salir o con Ctrl+C.

**Importante:** la llave `full` del coder le permite correr comandos sin preguntarte. La mesa de trabajo aparte protege tu carpeta principal, pero **no es una jaula**: es el mismo nivel de confianza que usar un agente en modo automático. Úsalo en tus propios proyectos.

---

## Desarrollo

```bash
npm run dev                 # recompila a dist/ cada vez que guardas (tsc --watch); pruébalo con nexa-dev
npm run typecheck
npm test                    # vitest
npm run build               # compila a dist/ y deja ejecutable dist/cli.js
```

```
src/
├── cli.ts              ← comandos (commander)
├── config/             ← esquema (zod), valores por defecto, carga y combinación
├── agents/             ← plantillas de comando y ejecución segura de agentes
├── spec/               ← lectura y revisión del plano (check-spec)
├── prompts/            ← relleno estricto de plantillas de prompt
├── review/             ← formulario del inspector y cálculo del veredicto
├── tasks/              ← piezas puras: nombres, borradores, revisiones, PR, correcciones
├── release/            ← npm run release: versión y CHANGELOG a partir de los commits
└── commands/           ← un archivo por comando
prompts/                ← los prompts de cada rol (planner, spec-writer, coder, reviewer)
```

Convenciones:

- Commits con **Conventional Commits**: `tipo(tema): descripción`.
- La lógica pura va separada de lo que ejecuta procesos, para poder probarla con tests rápidos.
- Los agentes se prueban con **scripts falsos** que imitan a la IA.

### Publicar una versión

nexa usa versiones `MAYOR.MENOR.PARCHE` ([SemVer](https://semver.org/lang/es/)), y el tipo de los commits decide cuál sube:

| Commits desde la última versión | Sube |
|---|---|
| algún cambio que rompe (`feat!:` o `BREAKING CHANGE:` en el cuerpo) | MAYOR: `0.4.2` → `1.0.0` |
| algún `feat:` | MENOR: `0.4.2` → `0.5.0` |
| solo `fix:` o `perf:` | PARCHE: `0.4.2` → `0.4.3` |
| solo `docs:`, `test:`, `chore:`… | nada: no hace falta versión |

```bash
npm run release -- --dry-run     # muestra la versión y el CHANGELOG, sin tocar nada
npm run release                  # pregunta antes de crear y antes de subir
npm run release -- --as patch    # fuerza el tipo (p. ej. cuando solo hay docs)
```

Antes de hacer nada revisa que estés en `main`, sin cambios pendientes, igual que GitHub y con las pruebas en verde. Luego actualiza `package.json` y `CHANGELOG.md`, hace el commit `chore(release): vX.Y.Z`, crea la etiqueta `vX.Y.Z` y, si confirmas, sube los dos juntos (`git push --atomic`, nunca `--force`).

## Limitaciones conocidas

- **opencode** no distingue niveles de permiso desde la línea de comandos: `write` y `full` usan `--auto`.
- Aún no hay un comando para **limpiar tasks terminados**. Por ahora, después de unir un PR, hazlo a mano: `git worktree remove ../<repo>-tasks/<n>-<nombre>` y `git branch -d task/<n>-<nombre>`.
- `gh pr edit` falla en algunas versiones de `gh` (por "Projects classic"), así que nexa actualiza los PRs con `gh api` directamente.
