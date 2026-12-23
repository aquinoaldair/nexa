# Guía de nexa

Referencia de configuración, comandos, compatibilidad y desarrollo. [Volver al README](../README.md).

[Inicio y detección](#inicio) · [Comandos](#comandos) · [Configuración](#configuracion) · [Specs](#specs) · [Seguridad](#seguridad) · [Compatibilidad](#compatibilidad) · [Contribuir](#contribuir)

<a id="inicio"></a>

## 🔌 Conectar y listo: `nexa init`

`nexa init` funciona como una computadora que reconoce una impresora: mira el proyecto, sabe qué stack es y escribe los comandos que ese stack necesita. No eliges nada de una lista. Al final, **corre build, lint y las pruebas una vez para comprobar que funcionan.** Si alguno ya falla en tu carpeta (por ejemplo, un lint que marca archivos viejos), te lo dice ahora, en vez de que falle cada intento del coder por algo que no tocó.

```
$ nexa init
+ Creado .nexa.yml  (detectado: React + Vite (npm))

Comprobar los comandos:
  build: npm run build
  test: npm test
  ¿Corro build y las pruebas una vez para comprobarlo? [S/n]
  ✓ build (1.2s)
  ✓ test (0.9s)
```

| Stack | Cómo lo reconoce | Qué propone |
|---|---|---|
| **JavaScript / TypeScript** | `package.json` (React, Vue, Next.js, Nuxt, Svelte, Vite…) | Instalar con el gestor de su lockfile (npm, pnpm, yarn); los scripts `build`, `lint` y `test`; `e2e` si hay Playwright o Cypress |
| **Python** | `pyproject.toml` o `requirements*.txt` (pip, uv o poetry según el lockfile) | Crear el entorno virtual e instalar (`uv sync --locked`, `poetry install` o `python3 -m venv .venv` + `pip install`); `pytest` y `ruff` dentro del entorno, si están en las dependencias |
| **PHP** (y **Laravel**) | `composer.json` (Laravel: además `artisan`) | `composer install`; Pest o PHPUnit (`php artisan test` en Laravel 7+) y Pint o el lint de `composer.json`; en Laravel, el `.env` desde `.env.example` + `php artisan key:generate` |
| **Flutter / Dart** | `pubspec.yaml` | `pub get` y `analyze`; `test` solo si hay carpeta `test/` |
| **Go, Rust, Ruby** | `go.mod`, `Cargo.toml`, `Gemfile` | Por ahora solo reinstala sus dependencias cuando cambian; los comandos los escribes tú |

**Las reglas de las recetas:**

- **Las pruebas de cada parte se suman.** Si el proyecto tiene servidor y front, cada uno con sus pruebas, `test` corre las dos: por ejemplo `pytest && npm test`.
- **Solo propone lo que existe.** Si no hay con qué correr pruebas, `test` queda comentado en vez de un comando que fallaría siempre. El `test` de relleno de `npm init` no cuenta.
- **Tu `.env` real no llega al worktree** si hay un `.env.example`: el worktree arma el suyo desde el ejemplo.
- **Comprueba la configuración de la base cuando puede.** En PHP, revisa `phpunit.xml` y, si detecta que las pruebas usarían la base de desarrollo, deja `test` comentado. Para servicios compatibles de Docker Compose puede crear una copia por task (ver abajo). Revisa los comandos y la configuración de tu proyecto antes de ejecutarlos.
- **Si el proyecto corre en Docker Compose**, sus comandos pueden correr en la imagen del proyecto (ver abajo).
- **Te avisa lo que falta en tu máquina:** las herramientas del stack que no están instaladas. En PHP, también las extensiones que pide `composer.lock`, con el `apt install` que las trae.

**Al final, qué comprueba nexa y qué le falta.**

Lo que nexa no comprueba te toca revisarlo a ti en cada PR. Por eso `init` cierra diciendo qué comprueba nexa en este proyecto, qué ganas con cada pieza y, para lo que falta, **el task que lo agrega, listo para copiar**:

```
Lo que nexa comprueba antes de entregar cada task (lo demás te toca revisarlo a ti en cada PR):
  ✓ setup  cada task arranca en su propio worktree, con las dependencias instaladas
  ✓ build  si el código no compila, el task no se entrega
  ✗ test   no hay (busqué un script test en package.json): nadie corre el código, solo lo revisa la IA
  ✗ e2e    no hay: lo que se ve en la página te queda como revisión manual
  ✗ lint   no hay: cada intento escribe con su propio estilo

Para que nexa sea la fuente de la verdad, agrega lo que falta. Un task para cada uno, en este orden:

  1. Pruebas del front
     nexa task new 'Agrega pruebas del front con Vitest y Testing Library (…). Pon "npm test" en test: de .nexa.yml (…).'

  2. Pruebas de navegador
     nexa task new 'Agrega pruebas de navegador con Playwright (…). Pon "npm run e2e" en e2e: de .nexa.yml.'

  3. Lint
     nexa task new 'Agrega ESLint con la configuración recomendada para React (…). Pon "npm run lint" en lint: de .nexa.yml.'
```

- **Cada receta sabe qué recomendar para su stack:** Vitest, Playwright y ESLint en JavaScript; pytest y Ruff en Python; Pest y Pint en PHP; flutter_test en Flutter. Las pruebas de navegador solo se recomiendan si hay páginas: un CLI o una API no las necesitan.
- **El task termina poniendo su comando en `.nexa.yml`.** La revisión lee el `.nexa.yml` del task, así que las pruebas nuevas se corren desde ese mismo PR. Si el comando corre en Docker, ya va con `{docker}`.
- **Nunca bloquea:** un proyecto sin pruebas funciona desde el primer día, pero el PR lo dice arriba de todo: "⚠️ Sin pruebas automáticas: nadie corrió este código, solo lo revisó la IA". Si el PR trae revisiones manuales y no hay pruebas de navegador, también dice que con `e2e:` nexa las haría.

Todo se puede cambiar a mano en `.nexa.yml`; `nexa init --force` lo vuelve a generar.

**¿Tu stack no está?** Cada stack es una **receta**: un archivo en `src/recipes/` con todo lo que nexa sabe de él (cómo reconocerlo, qué comandos proponer, qué archivos obligan a reinstalar). Una receta es una función pura: mira el proyecto solo para leer y devuelve datos; no corre comandos ni usa la red, y una prueba lo garantiza. Las recetas viven solo en este repo: para agregar una (Django, Go, Rails…), abre un PR con el archivo, su lugar en `src/recipes/index.ts` y sus pruebas en `src/project/detect.test.ts`. Revisarla es revisar los comandos que propone, porque son los que nexa correrá en la máquina de quien la use.

<details>
<summary><b>🐳 Igual que producción: comandos en Docker (<code>{docker}</code>)</b></summary>

<br>

Tu máquina y producción casi nunca tienen la misma versión del lenguaje ni las mismas librerías del sistema. Si el coder instala dependencias con lo de tu máquina, puede dejar un lockfile que en producción no instala; si las pruebas pasan aquí, no sabes si pasan allá. Por eso, si tu proyecto tiene en Docker Compose el servicio que corre su código (el que monta la carpeta del proyecto), `nexa init` propone que **los comandos de ese lenguaje corran en un contenedor desechable con esa imagen**. Los marca con `{docker}`.

Cada receta dice qué comandos son de su lenguaje. **Hoy lo hace la de PHP** (`composer`, `php`, `vendor/bin/`); otros lenguajes pueden sumarse igual. Por ejemplo, en un proyecto PHP:

```yaml
docker:
  image: "tienda-app:php8.3"      # la de tu servicio app
  workdir: "/var/www"
  services: ["db"]               # las pruebas hablan con db: cada task usa su propia copia
  databases: ["tienda_test"]     # las bases que nexa crea en cada copia

commands:
  setup: "{docker} composer install && npm ci && cp .env.example .env && {docker} php artisan key:generate"
  build: "npm run build"          # node sigue en tu máquina: la imagen de PHP no lo trae
  lint:  "{docker} vendor/bin/pint --test"
  test:  "{docker} php artisan test -d memory_limit=-1"
```

nexa cambia `{docker}` por el `docker run` completo, para que `.nexa.yml` quede legible:

- **Monta la carpeta desde donde se corre** (`"$PWD"`): en el worktree de un task prueba el código de ese worktree, no el de tu carpeta principal.
- **Con tu usuario** (`-u`): lo que se genera (`vendor/`, cachés) queda a tu nombre y `task clean` lo puede borrar.
- **Sin el entrypoint de la imagen**: suele arrancar o preparar el servidor de la app y, con tu usuario, puede fallar. Si tu imagen lo necesita para correr comandos, pon `entrypoint: true`.
- **Con la caché de dependencias de tu máquina** (hoy, la de composer): instalar en un worktree nuevo tarda segundos, no minutos.
- **En PHP, las pruebas llevan `-d memory_limit=-1`**: las imágenes de PHP no traen `php.ini` y usan el límite de 128 MB, que una suite mediana rebasa.
- **El coder lo sabe**: su prompt le da el prefijo para cualquier otro comando del lenguaje (instalar una dependencia, generar un archivo) y le pide no usar el de la máquina.
- **Una base de datos propia por task**: si las pruebas hablan con un servicio de compose (`DB_HOST=db`), cada task usa **su propia copia** de ese servicio. nexa la levanta con tu mismo `compose.yaml`, bajo otro nombre de proyecto, así que tiene la misma imagen y las mismas credenciales. Arranca vacía, va en una red que solo ve ese task y lleva el mismo nombre (`db`), así que el proyecto no cambia nada. Dos tasks pueden probar al mismo tiempo usando esas copias; revisa que tus scripts no apunten por fuera a la base de desarrollo.
  - Le quita lo que chocaría con tu entorno encendido: puertos publicados, `container_name` y los volúmenes de datos.
  - Crea las bases de `databases:` con las credenciales que la propia imagen tiene; nexa nunca ve contraseñas. Hoy sabe hacerlo en PostgreSQL y MySQL/MariaDB.
  - Vive mientras dura el comando (los intentos de `task run` la comparten) y se borra al terminar, también con Ctrl+C. Si algo la dejó encendida, `task clean` la borra.
  - Los scripts que lanzan sus propios contenedores (como unas pruebas de navegador) reciben la red de la copia en `$NEXA_DOCKER_NETWORK`. Si un script tiene escrita a mano la red de tus contenedores (`--network tienda_default`), en un task usaría tu base de desarrollo: `init` lo encuentra, te muestra el cambio (`"${NEXA_DOCKER_NETWORK:-tienda_default}"`: en un task, la red de su copia; a mano, la de siempre) y lo hace si le dices que sí. Cambia scripts `.sh` y de `package.json`; en otros archivos, como un Makefile, te dice qué línea cambiar.
  - Arrancar cuesta unos segundos por comando: unos 6 s PostgreSQL y unos 16 s MySQL.
- **Necesita** la imagen construida (`docker compose build app`); si falta, `init` te lo dice. No hace falta encender nada más. Corre `nexa init` en tu carpeta principal: el nombre de la imagen sale de ahí.
- **De compose solo se copian nombres**, nunca variables: pueden traer contraseñas, y `.nexa.yml` va en git. Tampoco se usa el entorno del servicio (que suele apuntar a tu base de desarrollo).

</details>

---

<a id="comandos"></a>

## 🧰 Comandos

### Tasks

| Comando | Qué hace | ¿Usa IA? |
|---|---|:---:|
| `nexa task new "<idea>" [--slug <nombre>]` | Entrevista interactiva; luego el redactor escribe la spec y `check-spec` la revisa (con hasta 2 correcciones automáticas). Después [otra IA la compara con la entrevista](#fidelidad). En cuanto la spec queda aprobada, abre el task (`task open`), sin preguntar: si hace falta un ajuste, `task edit`. Si el trabajo es grande, propone [dividirlo](#partes) y abre un task por parte. Antes de la entrevista baja lo último de la rama base a tu carpeta. Si quedan advertencias, las muestra y lo abre igual. | ✅ |
| `nexa task new … --reuse-interview` | Rehace la spec a partir de una entrevista ya guardada, sin repetirla. | ✅ |
| `nexa task new … --force` | Reemplaza un borrador que ya existe con ese nombre. | ✅ |
| `nexa task new … --chat` | La entrevista la hace el agente de tu chat: nexa prepara el borrador e imprime la guía, sin abrir otra sesión. Lo usa la skill `/nexa-new`. Con `--continue`, retoma una entrevista guardada donde se quedó (en la terminal: `nexa task edit <nombre>`). | — |
| `nexa task new … --no-open` | Solo deja el borrador en `.nexa/drafts/<nombre>/`, sin abrir el task: para revisar o editar la spec a mano antes. Después: `nexa task open <nombre>`. En el chat, pide "solo el borrador" al usar `/nexa-new`. | ✅ |
| `nexa task edit <nombre \| n>` | Cambia una spec sin empezar de cero. El entrevistador retoma la plática (solo sobre lo que cambia), el redactor rehace la spec y check-spec la revisa. Si es un borrador, lo abre al aprobarse la spec (con `--no-open`, no); si el task ya está abierto, hace commit de la spec nueva en su rama, la sube y actualiza el issue, y el siguiente `task run` ajusta el código. Con el PR unido o cerrado no se edita. `--sin-entrevista` solo rehace la spec. | ✅ |
| `nexa task open <nombre>` | Lo corre `task new` al aprobarse la spec; a mano, sirve para un borrador que dejaste con `--no-open`; si se dividió en partes, las abre todas, en orden. Revisa todo **antes** de tocar GitHub o GitLab, también que nadie haya subido ya un task con ese nombre desde otra máquina. Después crea el issue, la rama `task/<n>-<nombre>` y el worktree, archiva la spec en `specs/<n>-<nombre>/`, hace push, borra el borrador y prepara el worktree con `commands.setup`. Con [`profile: product`](#producto), solo crea el issue y la rama con la spec. | — |
| `nexa task setup` | Corre `commands.setup` a mano dentro del worktree, para un worktree creado antes de configurarlo o para repararlo. | — |
| `nexa task check [<n>] [--json]` | Control de calidad de un task. Sin número, revisa el worktree donde estás; con número, el de ese task, desde el repo o desde cualquier worktree. Rápido; córrelo las veces que quieras. | — |
| `nexa task submit` | `task check`, luego el revisor y, si pasa, push del commit revisado y PR (o actualiza el PR si ya existe). Sirve también para entregar un trabajo que ya pasó cuando solo falló abrir el PR: no vuelve a programar. | ✅ |
| `nexa task run <n>` | Todo el ciclo: coder → check → revisor → PR, con hasta 5 intentos. Se puede correr desde el repo o desde cualquier worktree. Si el task no tiene worktree en tu máquina (lo abrió alguien con [`profile: product`](#producto)), lo crea desde su rama. Antes de programar comprueba [lo que el task necesita](#dependencias) y trae [lo último de la rama base](#al-dia). Solo hay una corrida por task a la vez, y no empieza si la carpeta tiene otra rama o [cambios sin commit que pueden ser tuyos](#seguridad). Con el PR unido o cerrado tampoco empieza: otro cambio es otro task. | ✅ |
| `nexa task history [--json]` | Resumen del historial de `task run` en este repo. | — |
| `nexa stats [--dias <n>] [--repo] [--sin-red] [--json]` | [Estadísticas](#stats) de todos tus proyectos: entregas, tiempos, qué falla, specs corregidas y PRs unidos. Últimos 30 días; `--dias todo` para todo. | — |
| `nexa task clean [<n>] [--yes]` | Quita los tasks terminados: worktree, rama local y rama en el remoto. Sin número, solo los que tienen su PR unido; con número, también uno cerrado sin unir o sin PR. No toca un PR abierto, cambios sin commit ni commits que no estén en el PR; pregunta antes, salvo que uses `--yes`. | — |

### Utilidades

| Comando | Qué hace |
|---|---|
| `nexa init [--force]` | Crea `.nexa.yml` en el repo actual (y la config global si no existe) y comprueba el comando de pruebas. |
| `nexa config [--json]` | Muestra la configuración final, ya combinada, y de qué archivos salió. |
| `nexa check-spec <archivo> [--json]` | Revisa que una spec tenga todas sus partes. Sale con código 1 si se rechaza. |
| `nexa agents list` | Lista los agentes y qué rol usa cada uno. |
| `nexa agents preview <rol> [prompt]` | Muestra el comando exacto que se ejecutaría para un rol, sin ejecutarlo. |
| `nexa agents test [agentes…]` | Pide a cada agente que responda "OK", para comprobar que funciona. |
| `nexa update [--check]` | Cambia esta instalación a la última versión publicada y muestra qué cambió. Si algo falla, regresa sola a la versión de antes. Si instalaste las skills, las cambia por las de la versión nueva. |
| `nexa skills install [--dir <carpeta>]` | Instala las skills de nexa en tus agentes, para usar nexa desde el chat (ver abajo). |
| `nexa skills remove [--dir <carpeta>]` | Quita las skills de nexa. Solo toca las suyas. |

<a id="skills"></a>

### 💬 Desde el chat de tu agente: skills

Si trabajas platicando con un agente (Claude Code, Codex…), no tienes que salir del chat para usar nexa. Las skills son instrucciones que le dicen a tu agente qué comando de nexa correr y cómo contarte el resultado. Con ellas haces todo el ciclo desde el chat: `/nexa-new` → `/nexa-run`.

```
nexa skills install
```

Las instala en cada agente que tengas: Claude Code (`~/.claude/skills`) y Codex (`~/.agents/skills`). Para otro agente que lea skills (carpetas con `SKILL.md`, el formato abierto de Agent Skills), dile dónde las busca: `nexa skills install --dir <carpeta>`.

| En el chat | Lo que hace tu agente |
|---|---|
| `/nexa-new agregar filtro por fecha` | Te entrevista ahí mismo, en el chat, con la guía de nexa, y aprovecha lo que ya platicaron. Después nexa escribe y revisa la spec y abre el task, y el agente te da su número. |
| `/nexa-run 12` | Corre `nexa task run 12` en segundo plano y te avisa al terminar, con el link del PR o con lo que falló. Nunca une el PR. |
| `/nexa-check 12` | Corre `nexa task check 12 --json` y te dice qué pasa y qué falla, en pocas líneas. |

- **También en tus palabras:** "corre el task 12 con nexa" usa la misma skill. En Claude Code se escriben con `/`; en Codex, con `$` (`$nexa-check 12`).
- **Son instrucciones, no otro nexa:** quien hace el trabajo sigue siendo nexa, con tus roles y tus reglas.
- **Fuera del sandbox:** nexa necesita red (GitHub o GitLab) y escribir en el worktree del task. Si tu agente corre comandos en un sandbox, como Codex, la skill le dice que corra nexa fuera de él, pidiéndote el permiso.
- **Al día:** `nexa update` las cambia por las de la versión nueva. Si un agente ya tiene una skill tuya con el mismo nombre, nexa no la toca.
- **`/nexa-new` entrevista en tu sesión:** la hace el agente con el que platicas, no el `planner` de `roles:`, y con las mismas instrucciones. Así aprovecha lo que ya se habló. La spec la siguen escribiendo y revisando nexa y tus roles.

<details>
<summary><b>🧪 Qué revisa <code>task check</code></b></summary>

<br>

| Revisión | La pregunta |
|---|---|
| Es un task | ¿Estás en una rama `task/<n>-<nombre>`? |
| Worktree limpio | ¿Todo está en commits? Lo que no tiene commit no llegaría al PR. |
| Hay trabajo | ¿Hay cambios de código, además de la spec? |
| Commits convencionales | ¿Todos los mensajes cumplen `tipo(tema): descripción`? |
| Sin conflictos | ¿Se puede unir a `origin/<base>` sin conflictos? Se prueba en memoria. |
| setup | Si cambiaron los archivos de dependencias (o nunca se preparó el worktree), vuelve a correr `commands.setup`. Si no, se salta. |
| build / lint / test / e2e | ¿Pasan los comandos de `.nexa.yml`? Solo se corren si todo lo anterior pasó. `e2e`, las pruebas de navegador, va al final porque es el más lento. |

El veredicto se guarda atado al commit exacto (`.nexa/check/<sha>.json`): si cambias una línea, hay que revisar de nuevo.

</details>

<details>
<summary><b>📊 El historial de <code>task run</code></b></summary>

<br>

Cada intento de `task run` deja una línea en `.nexa/historial.jsonl` del repo principal, así sobrevive cuando borras el worktree. Sirve para mejorar tus specs (y nexa) con datos, no con impresiones.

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

Cada línea guarda el task, el número de intento, el coder (agente, modelo y esfuerzo), cómo terminó (`entregado`, `falla_check`, `no_pasa`, `tiempo` o `error`), los segundos del coder y del revisor, el tamaño del cambio, qué revisiones o criterios fallaron y, si se entregó, el PR.

También deja una línea lo que no llega a ser un intento: una corrida que no empezó o que cortaste (con su motivo), una entrega con `task submit` y cada spec que se escribe, con las correcciones que necesitó.

<a id="stats"></a>
**`nexa stats`** junta el historial de todos los proyectos donde has usado nexa en esta máquina:

```
$ nexa stats
  Proyectos
    tienda   7 de 8 corridas entregadas · mediana 6m 36s · 5 de 5 PR unidos
    blog     7 de 7 corridas entregadas · mediana 1m 32s · 6 de 7 PR unidos

  Por qué no empezaron
      2 × setup falló
      1 × cambios sin commit

  Specs
    Aprobadas:            6 de 6 · 4 sin correcciones
    Con diferencias:      2 de 6 comparadas con la entrevista (faltaba 2 · contradecía 0 · nadie lo acordó 1)
```

- **Una corrida es un `task run`:** el mismo task puede tener varias. El tiempo para entregar suma sus intentos, sin contar setup.
- **Entregado no es unido:** los PRs unidos se preguntan a GitHub o GitLab en ese momento. nexa no espera ni vigila nada. Con `--sin-red` no pregunta.
- **Un proyecto que ya usabas** aparece cuando corres `nexa stats` (u otro task) dentro de él. La lista de carpetas está en `~/.local/state/nexa/proyectos`.
- **Con pocas corridas, léelo como una pista:** por eso muestra cantidades y no porcentajes.

- **Solo vive en tu máquina:** nada sale a internet.
- **Los archivos de prueba se reconocen por el nombre** (`*.test.ts`, `*Test.php`, `*_test.dart`, `tests/`…). Es una aproximación.
- **No mide tokens ni costo:** los agentes corren en modo texto y no lo reportan.

</details>

---

<a id="producto"></a>

## 👥 Para quien no programa: `profile: product`

Alguien de producto (un PM, quien lleva el proyecto) puede crear los tasks, y quien programa los corre. La entrevista la contesta quien sabe qué se necesita; el código lo escribe el coder y lo revisa quien programa.

Va en la config personal de esa persona (`~/.config/nexa/config.yml`):

```yaml
profile: product
```

Con eso cambian dos cosas, solo en su máquina:

| | `dev` (por defecto) | `product` |
|---|---|---|
| La entrevista | Puede hablar de código y pedirte decisiones técnicas | Habla de la tarea con las palabras de quien usa la app: pantallas, botones, mensajes. Las decisiones técnicas las toma el entrevistador y quedan anotadas para quien programa |
| `task open` | Issue, rama, worktree y setup | Issue y rama con la spec. Sin worktree ni setup: no hace falta tener el proyecto instalado |

El flujo:

1. **Producto**, en el chat de su agente: `/nexa-new agregar filtro por fecha` y contesta la entrevista. En cuanto la spec queda aprobada, se crea el issue #12 con la spec.
2. **Quien programa** lee el issue y corre `nexa task run 12` (o `/nexa-run 12`). Como en su máquina el task no tiene worktree, nexa lo crea desde la rama, corre el setup y empieza. Si la spec necesita un ajuste: `nexa task edit 12`.
3. **Quien programa** revisa el PR y lo une.

Lo que necesita quien es de producto: el repo clonado (sin instalar dependencias), nexa con sus skills (`nexa skills install`), su agente (por ejemplo, Claude Code) y sesión en GitHub o GitLab con permiso de escritura en el repo, para crear el issue y subir la rama con la spec.

- **El perfil es de cada persona:** en `.nexa.yml` se rechaza, porque lo heredaría todo el equipo.
- **La spec viaja en git:** quien programa corre lo que está en la rama del task, no el texto del issue, que cualquiera con acceso puede editar.
- **La spec sigue siendo técnica donde hace falta:** el redactor la escribe para el coder. Lo que cambia es la plática.

---

<a id="commander"></a>

## 📋 Tareas en commander

Si el equipo lleva sus tareas en commander, nexa puede crear la tarea en el tablero al abrir cada task. Es por proyecto: solo lo hacen los proyectos que lo piden.

**En el proyecto** (`.nexa.yml`, va en git):

```yaml
commander:
  project: 12       # ID o UUID del proyecto en commander
  assignee: 34     # quién la programa: ID o nombre (sin esto, se asigna a quien abre el task)
  # board: 5       # ID o nombre del tablero; solo si el proyecto tiene más de uno
```

**En tu máquina** (`~/.config/nexa/config.yml`, no va en git), la URL de su servidor MCP:

```yaml
commander:
  url: https://<tu-commander>/<tu-llave>/mcp
```

La URL lleva tu llave, por eso nunca va en `.nexa.yml`: ahí se rechaza. `nexa config` la muestra oculta.

Al abrir el task, nexa crea la tarea con lo que ya trae la spec:

| En commander | Sale de |
|---|---|
| Título | El título de la spec |
| Descripción | "Problema" y el link al issue |
| Alcance | "Qué debe hacer" y "Fuera de alcance" |
| Criterio de aceptación | Los criterios CA-1, CA-2… |

Después vincula la rama del task a la tarea y agrega al issue una línea con el link a la tarea. La tarea entra en la columna que commander usa por defecto (Backlog), y nexa la va moviendo:

| Cuándo | Columna |
|---|---|
| Al abrir el task | Backlog |
| Al empezar `nexa task run` | En progreso |
| Al abrir o actualizar el PR (MR) | Revisión, con un comentario con el link del PR al abrirlo (y cuántas [capturas](#capturas) trae) |
| Al limpiar con `nexa task clean` un task con el PR unido | Hecho, con un comentario con el link del PR |

Para encontrar la tarea, nexa lee su número en la línea "📋 Tarea en commander" del issue, así que funciona aunque el task lo haya abierto otra persona. Antes de moverla confirma que la tarea tenga vinculada la rama del task; si no, no la toca. nexa no vigila GitHub ni GitLab: el paso a Hecho llega con `task clean`, que es lo que se corre después de unir.

- **Sin IA:** nexa le habla directo al servidor MCP de commander, como a GitHub o GitLab.
- **Si commander falla, el task sigue igual** (abierto, corriendo o limpio). nexa avisa y la tarea se crea o se mueve a mano.
- **Si alguien no tiene la URL en su config**, abre el task igual y nexa le avisa que no creó la tarea.

---

<a id="configuracion"></a>

## ⚙️ Configuración

Hay dos archivos, y el del proyecto gana sobre el global:

| Archivo | Dónde | ¿Va en git? | Para qué |
|---|---|:---:|---|
| Global | `~/.config/nexa/config.yml` | No | Cómo invocar cada agente, qué agente usa cada rol en tu máquina, tu [perfil](#producto) y tu llave de [commander](#commander) |
| Proyecto | `.nexa.yml` en la raíz del repo | Sí | Rama base, comandos del proyecto, límites, roles solo para ese proyecto y su proyecto en [commander](#commander) |

### Roles

| Rol | Trabajo | Modo | Llave | Esfuerzo por defecto |
|---|---|---|---|---|
| `planner` | Te entrevista | interactivo | (tú apruebas en la conversación) | `xhigh` |
| `spec_writer` | Escribe la spec | headless | `write` | `xhigh` |
| `coder` | Programa | headless | `full` | `high` |
| `reviewer` | Compara la spec con la entrevista, y el código con la spec | headless | `write` | `high` |

Por defecto **los 4 roles usan `claude`**. El reviewer puede ser el mismo agente que el coder: corre en una sesión nueva, sin ver el razonamiento del coder, así que revisa con ojos frescos.

**Modelo y esfuerzo por rol.** Cada rol puede tener su `model` y su `effort` (cuánto razona la IA: `minimal`, `low`, `medium`, `high`, `xhigh` o `max`; cada agente acepta los suyos). La entrevista y la spec piensan más por defecto, porque son lo que más pesa en que un task salga bien a la primera. Si un rol no dice `effort`, se usa el de la tabla. Un nivel mal escrito es error al cargar la config: claude, por ejemplo, ignora en silencio un esfuerzo que no conoce. Míralo todo con `nexa agents list`.

```yaml
roles:
  planner:     { agent: claude, effort: xhigh }
  spec_writer: { agent: claude, model: opus, effort: xhigh }
  coder:       { agent: claude, model: opus, effort: high }
  reviewer:    { agent: claude, effort: max }
```

Las **llaves** (permisos) las fija nexa por rol, no la config, para que un error en un archivo no le dé a un rol más permisos de los que necesita:

- `write`: leer el proyecto y escribir archivos.
- `full`: además, correr comandos sin pedir permiso.

### Ejemplo de `.nexa.yml`

```yaml
base_branch: main
forge: github        # o gitlab; si falta, nexa lo deduce del remoto origin

commands:
  setup: "npm ci"
  build: "npm run build"
  lint: "npm run lint"
  test: "npm test"
  e2e: "npm run e2e"   # opcional: pruebas de navegador (ver abajo)

# Hasta cuánto puede trabajar el coder en un intento antes de que nexa lo corte.
# Es una red de seguridad, no lo que se espera que tarde. Por defecto: 15.
limits:
  coder_minutes: 25

# Solo en este proyecto (cada rol se reemplaza completo):
# roles:
#   coder: { agent: claude, model: opus, effort: xhigh }

# Crear la tarea en commander al abrir cada task (ver "Tareas en commander"):
# commander:
#   project: 12
#   assignee: 34
```

<details>
<summary><b>🔁 Usar codex en todo, con un modelo específico para el revisor</b></summary>

<br>

`~/.config/nexa/config.yml`:

```yaml
roles:
  planner: { agent: codex }
  spec_writer: { agent: codex }
  coder: { agent: codex }
  reviewer: { agent: codex, model: gpt-5 }
```

</details>

<details>
<summary><b>🧱 Preparar el worktree: <code>commands.setup</code></b></summary>

<br>

El worktree de cada task **solo trae lo que está en git**. Las dependencias instaladas (`node_modules/`, `vendor/`…) y archivos como `.env` no llegan, y sin ellos las pruebas fallan por algo que no es culpa del coder. `setup` es el comando que los trae:

| Stack | `setup` típico |
|---|---|
| JavaScript / TypeScript | `npm ci` (o `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`) |
| Python | `uv sync --locked`, `poetry install` o `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt` |
| PHP / Laravel | `composer install && npm ci && cp .env.example .env && php artisan key:generate` |
| Flutter | `flutter pub get` |
| Con Docker Compose | Lo mismo, con `{docker}` delante de lo que corre en la imagen: `{docker} composer install && npm ci && …` |

- **Cuándo corre:** al final de `task open`, antes del primer intento de `task run` si el worktree no está listo, y en `task check` cuando cambian los archivos de dependencias (`package.json`, `composer.lock`, `pubspec.yaml`…). A mano: `nexa task setup`.
- **`$NEXA_REPO_ROOT`** es tu carpeta principal, para copiar desde ahí lo que git no trae. **`$PWD`** es el worktree del task.
- Si setup deja archivos que git no ignora, falla y te dice cuáles: agrégalos a `.gitignore`.

> ⚠️ **Ojo con el `.env`:** copiar el tuyo (`cp "$NEXA_REPO_ROOT/.env" .env`) trae tus secretos locales al worktree, donde la IA trabaja con la llave `full`. Por eso `nexa init` arma el `.env` desde `.env.example` cuando existe, y solo copia el tuyo si no hay ejemplo.

</details>

<details>
<summary><b>➕ Agregar otro agente</b></summary>

<br>

Cada agente es una plantilla de comando con huecos:

```yaml
agents:
  mi-agente:
    interactive: "mi-agente {model_flag} {effort_flag} {prompt}"
    headless: "mi-agente run {model_flag} {effort_flag} {permission_flag} {prompt}"
    model_flag: "--model {model}"
    effort_flag: "--effort {effort}"   # opcional: si no lo tiene, se usa el esfuerzo del agente
    default_model: rapido          # opcional
    permissions:
      write: "--allow-edits"
      full: "--allow-all"
```

- `{prompt}` se inserta como **un solo argumento**, sin pasar por una terminal: el texto de la IA nunca se interpreta como comando.
- `{model_flag}`, `{effort_flag}` y `{permission_flag}` desaparecen si no aplican.
- Un agente sin `effort_flag` (como opencode, que lleva el esfuerzo en el modelo) ignora el esfuerzo de fábrica; uno que pidas tú en un rol es error, antes de ejecutar.
- Revisa el resultado con `nexa agents preview coder`.

</details>

---

<a id="specs"></a>

## 📐 La spec

Es el contrato del task, con encabezados en español:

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
## Depende de                 (la pone nexa, si depende de otro PR)
## Contexto del código        (recomendada)
## Supuestos                  (recomendada)
## Revisión manual            (opcional)
## Capturas                   (opcional, solo con pruebas de navegador)
```

`nexa check-spec` rechaza una spec sin secciones obligatorias, sin criterios, o con un criterio sin `Dado`, `Cuando` o `Entonces`. También avisa de frases vagas en "Entonces", como "funciona correctamente". En [`examples/`](../examples/) hay una spec aprobada y uno rechazado.

<a id="partes"></a>
**🧩 Un trabajo grande se divide.** Si la idea trae varias entregas que sirven por separado, o más de unos 8 resultados que comprobar, el entrevistador propone partirla. Tú apruebas la división en la misma entrevista:

```
✓ 3 tasks de "pagos":
  #12 Registrar pagos
      ▶ ya se puede correr: nexa task run 12
  #13 Recordar pagos por correo
      ⛔ espera a que esté unido: #12
  #14 Reporte mensual
      ⛔ espera a que esté unido: #12
```

- **Por función, no por capa:** cada parte se puede probar y unir sola. Un cambio normal sigue siendo un solo task.
- **Todo o nada al escribir:** primero se escriben y revisan las specs de todas las partes, y solo si todas quedan aprobadas se abren los tasks.
- **Se puede retomar:** si algo falla a la mitad, el mismo comando sigue donde se quedó, sin repetir specs ni abrir dos veces una parte.
- **Avisa de posibles choques:** si dos partes independientes tocan los mismos archivos, te lo dice, pero puedes correrlas a la vez.

<a id="dependencias"></a>
**⛔ Depender de otro PR.** Un task puede necesitar algo que todavía no está en la rama base: otra parte, otro task o el PR de otra persona, aunque no use nexa. Se acuerda en la entrevista y queda en la spec, en el issue y en la tarea de commander:

```markdown
## Depende de
- Task #12 — Registrar pagos
- MR !45
```

`task run` lo comprueba en GitHub o GitLab antes de gastar IA:

| El PR del que depende | Qué hace nexa |
|---|---|
| Unido a la rama base | Empieza |
| Abierto | No empieza y te da el link para unirlo |
| No existe todavía | No empieza: corre primero ese task |
| Cerrado sin unir, o unido a otra rama | No empieza y te toca decidir |
| No se pudo consultar | No empieza |

Pregunta una vez y termina: nexa no se queda esperando ni une nada. Si la dependencia ya no aplica, quítala con `nexa task edit <n>`.

<a id="al-dia"></a>
**🔄 Siempre sobre lo último.**

- **Antes de la entrevista**, nexa baja los commits nuevos de la rama base a tu carpeta, si estás en esa rama y tus cambios no estorban. Si no se puede, no la toca y te avisa.
- **Antes de programar**, une la rama base a la rama del task, y baja lo que otra persona haya subido a esa rama. Si hay conflictos, los resuelve el coder como primera tarea. Si no pudo bajar los cambios, no empieza.

<a id="fidelidad"></a>
**La spec dice lo que acordaste.** `check-spec` mira la forma, no el contenido: una spec puede estar completa y olvidar que "solo un administrador puede borrar". Por eso, cuando pasa la revisión de formato, el rol `reviewer`, en una sesión nueva, la compara punto por punto con la entrevista:

- **Falta algo o lo contradice:** el redactor lo corrige, hasta 2 veces. Si no lo resuelve, nexa no abre el task: te muestra las diferencias y cómo seguir.
- **Agrega algo que nadie acordó:** el redactor lo quita. Si insiste, queda como advertencia.
- **No se pudo comparar** (sin cuota, por ejemplo): avisa y sigue.

Lo hacen `task new` y `task edit`. `task open` no: ahí la spec pudo cambiarse a mano a propósito.

**Cada criterio se comprueba sin una persona:** con una prueba, un comando del proyecto o leyendo el código. Lo que de verdad solo puede ver una persona va en **"Revisión manual"**, y el PR te lo muestra como lista de pendientes:

```markdown
## Revisión manual (para ti)
- [ ] Abrir http://localhost:8000/inertia y ver el título y el mensaje.
- [ ] Revisar que la consola del navegador no muestre errores.
```

**Con o sin pruebas de navegador.** Qué cuenta como "revisión manual" depende de si el proyecto tiene `commands.e2e` en `.nexa.yml`:

| | Sin `e2e` | Con `e2e` |
|---|---|---|
| "En el celular, el botón abre el menú" | Revisión manual: nadie en nexa ve la página | **Criterio**, con una prueba de navegador que lo comprueba |
| "La consola no muestra errores" | Revisión manual | **Criterio** |
| "El amarillo combina con el fondo" | Revisión manual | Revisión manual: es un gusto, ninguna prueba lo mide |

Sin `e2e`, `check-spec` rechaza criterios como "abrir la página en el navegador" y el redactor los reescribe solo. Con `e2e`, el entrevistador y el redactor convierten en criterios lo que se ve o se hace en la página, el coder escribe pruebas de navegador para ellos, `task check` las corre y el revisor las acepta como evidencia. `check-spec` avisa si un pendiente manual parece algo que una prueba de navegador podría comprobar. Sigue rechazando lo que solo hace una persona ("a mano", "a simple vista").

El comando `e2e` es del proyecto: nexa solo lo corre. Debe **levantar la app con el código de la carpeta donde se corre** (el worktree del task, no tus contenedores) y salir con error si una prueba falla. `nexa init` lo detecta si usas Playwright o Cypress; si tienes un script `e2e` en `package.json`, usa ese.

<a id="capturas"></a>

**📸 Capturas en el PR.** Un cambio que se ve (un diseño, un estilo, una pantalla nueva) se revisa mejor viéndolo. Si el proyecto tiene `e2e`, el redactor agrega a la spec una sección **"Capturas"** con las pantallas que quien revise debe ver, sin que nadie lo pida:

```markdown
## Capturas
- Página principal (`/`)
- Menú abierto en `/dashboard`, solo en celular
```

- **El coder las toma** al final de cada intento, con las pruebas de navegador del proyecto: la app de prueba y sus datos, nunca datos reales. Si la viñeta no dice tamaño, en computadora (1280×800) y en celular (375×667), con la página completa. Las deja en `.nexa/capturas/` del worktree, fuera de git, y el script con el que las tomó no va en ningún commit.
- **nexa las revisa:** solo sube imágenes PNG o JPEG de verdad (por su contenido, no por el nombre), de hasta 5 MB y como mucho 12. Cada intento empieza sin capturas, para que las del PR sean del último código.
- **El PR las muestra arriba**, en "📸 Así se ve", antes de la tabla del revisor. En GitLab nexa las sube al proyecto, igual que si las arrastraras a la descripción. GitHub no permite subir imágenes a un PR por su API: el PR dice cuántas hay y que quedaron en el worktree.
- **Nunca bloquean:** si el coder no dejó capturas o una no sube, nexa lo avisa y el PR se abre igual. Si se tomaron antes del último commit (por ejemplo, corregiste a mano y entregaste con `task submit`), el PR lo dice.
- **En commander**, el comentario al abrir el MR dice cuántas trae: "MR abierto con 2 capturas: <link>". commander no guarda imágenes, así que se ven en el MR.

Sin `e2e`, nadie en nexa abre la página: no hay capturas, y `check-spec` avisa si una spec las pide.

Si el PR cambia dependencias (`composer.lock`, `package-lock.json`…), la lista empieza con lo que tienes que instalar en tu carpeta principal después de unirlo, por ejemplo `composer install` y `npm ci`. Al unir llega el código nuevo, pero no sus librerías. nexa solo pone los instaladores, nunca el `setup` completo: pasos como `cp .env.example .env` borrarían tu `.env` real.

### Qué crea nexa y dónde

```
mi-proyecto/
├── .nexa.yml                       ← configuración del proyecto (en git)
├── .nexa/                          ← borradores, logs y veredictos (ignorado por git)
│   ├── drafts/<nombre>/            ← entrevista.md y spec.md antes de task open (y partes/, si se dividió)
│   ├── check/                      ← veredictos de task check y logs de las pruebas
│   ├── setup/  setup.json          ← log de setup y la huella de las dependencias (en cada worktree)
│   ├── review/                     ← cambios preparados y formularios del revisor
│   ├── run/                        ← salida de cada intento del coder
│   ├── capturas/                   ← las capturas del PR, si la spec las pide (en cada worktree)
│   └── historial.jsonl             ← una línea por intento de task run, corrida detenida, submit y spec (en el repo principal)
└── specs/<n>-<nombre>/             ← la spec archivada (en la rama del task)

mi-proyecto-tasks/                  ← worktrees, AL LADO del repo
└── <n>-<nombre>/                   ← una carpeta (worktree) por task, en su rama
```

---

<a id="seguridad"></a>

## 🛡️ Seguridad y límites

- **Nunca une un PR.** Esa decisión es tuya.
- **Nunca usa `--force`.** Si el remoto tiene commits que tú no, se detiene.
- **Solo publica el commit que se revisó.** Si hubo commits durante la revisión, se detiene.
- **No toca tu trabajo sin commit.** Si el worktree tiene cambios que pueden ser tuyos, `task run` te los muestra y no empieza. Los que dejó el coder en una corrida que se cortó los reconoce, porque siguen exactamente igual, y los retoma solo.
- **No corre el task equivocado ni dos veces a la vez.** Comprueba que la carpeta tenga la rama del task que pediste, antes de empezar y antes de publicar. Si ese task ya se está ejecutando, no lanza otra corrida.
- **No deja que el coder cambie la spec.** Si la modifica, `task run` se detiene en el acto.
- **El revisor solo mira.** Si modifica un archivo o hace un commit, su revisión se anula, y nexa no deshace nada por su cuenta.
- **Informa si la apertura queda a medias.** `task open` revisa condiciones antes de crear el issue; si algo falla después, te dice qué quedó hecho y cómo deshacerlo.
- **No deja procesos huérfanos.** Cada agente headless corre en su propio grupo de procesos, y nexa lo termina completo al acabarse el tiempo, al salir o con Ctrl+C.
- **Comprueba ciertos riesgos de base de datos.** La detección depende del stack y de la configuración; revisa tus comandos y conexiones antes de ejecutarlos.

> ⚠️ **Importante:** la llave `full` del coder le permite correr comandos sin preguntarte. El worktree aparte protege tu carpeta principal, pero **no es una jaula**: es el mismo nivel de confianza que usar un agente en modo automático. Úsalo en proyectos en los que confíes.

---

<a id="limitaciones"></a>

## 🚧 Limitaciones conocidas

- **opencode** no distingue niveles de permiso desde la línea de comandos: `write` y `full` usan `--auto`.
- `gh pr edit` falla en algunas versiones de `gh` (por "Projects classic"), así que nexa actualiza los PRs con `gh api` directamente.
- **GitLab:** nexa usa la API REST a través de `glab api`, con el host y la ruta del proyecto sacados del remoto `origin` (no de lo que glab adivine), para que un GitLab propio funcione igual que gitlab.com. El número del task es el **iid** del issue (el que se ve en la página). Cada forja es un archivo en `src/forge/`.

---

<a id="contribuir"></a>

## 🤝 Contribuir

Usa **otra** carpeta para programar nexa: `nexa update` se niega a tocar una copia que está en una rama o tiene cambios sin commit. Para probar tus cambios sin perder la versión instalada, un alias:

```bash
git clone https://github.com/aquinoaldair/nexa.git ~/code/nexa
cd ~/code/nexa && npm ci && npm run build
echo 'alias nexa-dev="node $HOME/code/nexa/dist/cli.js"' >> ~/.zshrc
```

`nexa` es la versión instalada; `nexa-dev`, la que estás programando.

```bash
npm run dev                 # recompila a dist/ cada vez que guardas (tsc --watch); pruébalo con nexa-dev
npm run typecheck
npm test                    # vitest
npm run build               # compila a dist/ y deja ejecutable dist/cli.js
```

<details>
<summary><b>🗺️ Mapa del código</b></summary>

<br>

```
src/
├── cli.ts              ← comandos (commander)
├── config/             ← esquema (zod), valores por defecto, carga y combinación
├── agents/             ← plantillas de comando y ejecución segura de agentes
├── spec/               ← lectura y revisión de la spec (check-spec)
├── prompts/            ← relleno estricto de plantillas de prompt
├── review/             ← formulario del revisor y cálculo del veredicto
├── recipes/            ← lo que nexa sabe de cada stack: una receta pura por archivo
├── forge/              ← dónde viven los issues y los PRs: GitHub (gh) o GitLab (glab api)
├── project/            ← nexa init: junta las recetas; comandos en Docker ({docker})
├── tasks/              ← piezas puras: nombres, borradores, revisiones, PR, correcciones, historial
├── release/            ← npm run release: versión y CHANGELOG a partir de los commits
└── commands/           ← un archivo por comando
prompts/                ← los prompts de cada rol (planner, spec-writer, spec-reviewer, coder, reviewer)
```

</details>

**Convenciones:**

- Commits con **[Conventional Commits](https://www.conventionalcommits.org/es/)**: `tipo(tema): descripción`.
- La lógica pura va separada de lo que ejecuta procesos, para poder probarla con tests rápidos.
- Los agentes se prueban con **scripts falsos** que imitan a la IA.

<details>
<summary><b>🏷️ Publicar una versión</b></summary>

<br>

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

Antes de hacer nada revisa que estés en `main`, sin cambios pendientes, igual que GitHub y con las pruebas en verde. Luego actualiza `package.json` y `CHANGELOG.md` (cada cambio con el título del commit y, debajo, su cuerpo: escribe ahí qué pasaba y qué cambia), hace el commit `chore(release): vX.Y.Z`, crea la etiqueta `vX.Y.Z` y, si confirmas, sube los dos juntos (`git push --atomic`, nunca `--force`).

</details>

---

<a id="requisitos"></a>

## ✅ Lo que un proyecto necesita para sacarle todo a nexa

nexa usa los comandos y herramientas de cada proyecto. La detección automática depende del stack, y solo puede comprobar lo que el proyecto le permite comprobar:

| | Qué necesita | Para qué | Si falta |
|:---:|---|---|---|
| 1 | Repo git con su remoto en GitHub o GitLab, y `main` al día | Los tasks salen de `origin/main`; son issues y PRs (MRs en GitLab) | nexa no arranca |
| 2 | Las herramientas del stack en tu máquina, o el proyecto en Docker Compose | `setup` prepara el worktree de cada task (instala dependencias) | `init` avisa; el setup falla |
| 3 | Pruebas automáticas que **pasan hoy** en `main` | Son lo único que comprueba que el código funciona; si ya fallan, nexa cree que el coder rompió algo | Sin pruebas solo opina la IA (`init` te da el task que las agrega); si fallan, cada intento termina en "falla check: test" |
| 4 | Una **base solo para pruebas**, si las pruebas usan base de datos; con servicios compatibles de Docker Compose nexa puede crear una copia por task | Las pruebas suelen vaciar la base que usan | Se llevarían tu base de desarrollo |
| 5 | Un `.env.example` completo, si el proyecto usa `.env` | El `.env` de cada worktree se arma desde ahí; tu `.env` real no llega a donde trabaja la IA | Las pruebas fallan por variables que faltan |
| 6 | Lint que **pasa hoy** en `main`, si hay lint | Si ya falla, cada intento falla por archivos que no tocó | `init` lo detecta al comprobar los comandos |
| 7 | Pruebas de navegador que levanten la app solas, si el proyecto tiene páginas | Lo que se ve y se hace en la página se comprueba sin ti | Te queda como revisión manual en cada PR |

<a id="detalles-stacks"></a>

### Detalles por stack

<details>
<summary><b>JavaScript / TypeScript</b></summary>

<br>

- Un script `test` de verdad en `package.json` (el de relleno de `npm init` no cuenta), que corra una vez y termine: por ejemplo `vitest run`.
- Un script `lint` (ESLint u otro).
- Para pruebas de navegador: Playwright o Cypress con un script `e2e`, que levante la app solo (en Playwright, `webServer` en `playwright.config`) con el código de la carpeta donde se corre.
- El lockfile en git (`package-lock.json`, `pnpm-lock.yaml` o `yarn.lock`): así el worktree instala exactamente las mismas versiones.

</details>

<details>
<summary><b>Python</b></summary>

<br>

- pytest (y Ruff, si quieres lint) declarados en `pyproject.toml` o en un `requirements*.txt`. Si no están declarados, nexa no los propone.
- Con pip, nexa crea el entorno en `.venv/` dentro del worktree; si git no lo ignora, setup le pone su propio `.gitignore`.
- `__pycache__/` en tu `.gitignore`: si no, lo que Python genera al correr las pruebas termina en un commit (`init` avisa).
- Con uv, `uv.lock` al día con `pyproject.toml`: `uv sync --locked` falla si no lo está.

</details>

<details>
<summary><b>PHP y Laravel</b></summary>

<br>

| Qué necesita | Para qué | Si falta |
|---|---|---|
| Pest o PHPUnit, más `nunomaduro/collision` en Laravel | collision hace que exista `php artisan test` | `init` deja `test` comentado y te da el task que las agrega |
| `mockery/mockery` en `require-dev` | Laravel lo necesita en las pruebas | Todas fallan con "Class Mockery not found" |
| La base de pruebas en `phpunit.xml`: otra `DB_DATABASE` (con `force="true"`) o SQLite en memoria | `RefreshDatabase` vacía la base que usan las pruebas | `init` no propone `test` y dice cómo arreglarlo |
| Esa base de pruebas **creada**, si la base vive en tu máquina (con Docker Compose, nexa la crea en la copia de cada task) | nexa no toca tu base | La comprobación de `init` falla y muestra el error |

**Con Docker Compose:**

| Qué necesita | Para qué | Si falta |
|---|---|---|
| Un servicio de PHP que monte la carpeta del proyecto (`volumes: - .:/var/www/html`) | De ahí sale la imagen donde corre todo lo de PHP (`{docker}`) | PHP corre en tu máquina |
| `DB_HOST` (u otro `*_HOST`) = el nombre de un servicio (`db`) | Así sabe con qué servicios hablan las pruebas: cada task usa su propia copia | Las pruebas corren sin base (bien con SQLite) |
| La imagen construida | `{docker}` corre en esa imagen; la copia de la base sale de tu `compose.yaml`, sin encender nada | `init` dice qué correr (`docker compose build`) |
| Correr `nexa init` en tu carpeta principal | El nombre de la imagen sale del nombre de esa carpeta | El comando apunta a otra imagen |

</details>

<details>
<summary><b>Flutter y Dart</b></summary>

<br>

- Una carpeta `test/`: sin ella, nexa no propone `flutter test` (fallaría).
- `analyze` funciona como lint, sin configurar nada.

</details>

<a id="compatibilidad"></a>

### Qué tan probado está

| Stack | Estado |
|---|---|
| PHP / Laravel con Docker Compose (PostgreSQL, o MySQL con SQLite en memoria para pruebas) | ✅ Probado de punta a punta en proyectos reales |
| Varios tasks probando al mismo tiempo, cada uno con su copia de la base | ✅ PostgreSQL probado de punta a punta (pruebas y navegador); 🟡 MySQL: la copia y sus bases probadas, falta un task completo |
| JavaScript / TypeScript (Node; Vue con Vitest y Playwright) | ✅ Probado de punta a punta |
| Python (pip y uv) | 🟡 Setup, pruebas y lint probados en proyectos reales; falta un task completo |
| Laravel sin Docker, Laravel Sail, MySQL o MariaDB como base de pruebas | 🟡 Debería funcionar; sin probar a fondo |
| Flutter / Dart | 🟡 Cubierto por las pruebas de nexa; sin probar en un proyecto real |
| Go, Rust, Ruby | ⚪ Solo reinstala dependencias; los comandos los escribes tú |
| Un `Dockerfile` sin Compose, o una imagen que copia el código adentro | ❌ Los comandos los escribes tú |

> 🎯 **La meta:** que cualquier proyecto funcione con `nexa init` sin tocar nada, o que nexa te diga exactamente qué le falta. ¿Tu stack no está, o tu proyecto no encaja? Abre un issue con los archivos que lo describen, sin secretos: `package.json`, `pyproject.toml`, `composer.json`, `compose.yaml`…

---

## 📄 Licencia

[MIT](../LICENSE) © 2026 Aldair Aquino. Úsalo, modifícalo y compártelo libremente.

<div align="center">
<br>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/nexa-dark.svg">
  <img src=".github/assets/nexa-light.svg" alt="nexa" width="120">
</picture>
<br>
<sub>Hecho para que la IA programe y tú decidas.</sub>
</div>
