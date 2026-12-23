<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/nexa-dark.svg">
  <img src=".github/assets/nexa-light.svg" alt="nexa" width="340">
</picture>

# De la idea al pull request, con IA.

nexa coordina agentes de IA para definir la spec, implementar el cambio, ejecutar las pruebas y revisar el código. Tú recibes un pull request verificado y decides cuándo hacer merge.

![Node.js](https://img.shields.io/badge/Node.js-22%2B-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Agentes](https://img.shields.io/badge/agentes-Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20opencode-6366F1)
![Plataformas](https://img.shields.io/badge/repos-GitHub%20%C2%B7%20GitLab-181717)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-14B8A6)

[Cómo funciona](#como-funciona) · [Stacks](#stacks) · [Instalación](#instalacion) · [Guía rápida](#guia-rapida) · [Equipos](#equipos) · [Documentación](docs/guia.md)

</div>

---

## ✨ ¿Por qué nexa?

Escribir código es solo una parte del desarrollo de software. nexa coordina todo el proceso, desde la definición del alcance hasta la revisión del código, integrándose con las herramientas que ya utiliza tu proyecto.

- **Desarrollo basado en especificaciones.** Cada idea se convierte en una spec con criterios de aceptación claros antes de escribir código.
- **Trabajos grandes, en partes.** Si una idea es muy grande, nexa propone dividirla en varios tasks, con su orden y sus dependencias, en una sola entrevista. Un task que depende de otro no se ejecuta hasta que su pull request esté unido.
- **Siempre sobre código actual.** nexa trae los últimos cambios de la rama principal antes de planear y antes de programar.
- **Validación automatizada.** nexa ejecuta los comandos de build, lint y pruebas configurados en tu proyecto.
- **Revisión independiente.** Una sesión de IA independiente evalúa el cambio frente a la spec. Si detecta problemas, nexa solicita correcciones al agente de desarrollo.
- **Entornos aislados.** Cada tarea cuenta con su propia rama y worktree. Con Docker, también dispone de una copia independiente de la base de datos, lo que permite ejecutar pruebas en paralelo sin afectar tu entorno de desarrollo.
- **Desde la terminal o el chat.** Inicia una tarea con `nexa task new` o `/nexa-new` en Claude Code o Codex. El agente te guía para definir los requisitos y nexa se encarga del resto.
- **Flexibilidad de agentes y plataformas.** Trabaja con Claude Code, Codex u opencode e integra tu flujo con GitHub o GitLab, incluidas las instancias de GitLab autohospedadas.
- **Control sobre cada entrega.** nexa abre el pull request o merge request. Tú decides si se integra el cambio.

<a id="stacks"></a>

## 🧩 Tu proyecto, tu stack

**nexa se adapta a tu proyecto, independientemente del lenguaje o framework.** Utiliza Git y los comandos definidos en `.nexa.yml`, sin requerir herramientas de pruebas específicas.

`nexa init` detecta las tecnologías de tu proyecto y propone una configuración inicial que puedes personalizar en cualquier momento.

| Stack | Detección automática | Nivel de validación |
|---|---|---|
| JavaScript / TypeScript | Proyectos y scripts | ✅ Ciclo completo con Node.js y Vue |
| PHP / Laravel | Dependencias y herramientas de pruebas | ✅ Ciclo completo, incluido Docker Compose en configuraciones compatibles |
| Python | Herramientas y comandos | 🟡 Setup, lint y pruebas en proyectos reales; falta un ciclo completo |
| Flutter / Dart | Preparación, análisis y pruebas | 🟡 Pruebas internas de nexa; falta validarlo en un proyecto real |
| Go, Rust y Ruby | Solo dependencias (las reinstala cuando cambian) | ⚪ Los comandos los defines tú |
| Otros stacks | Ninguna | ⚪ Los comandos los defines tú en `.nexa.yml` |

✅ probado en proyectos reales · 🟡 probado en parte · ⚪ sin detección de comandos

El nivel de soporte puede variar según las herramientas y la configuración del proyecto. Consulta la [matriz de compatibilidad](docs/guia.md#compatibilidad) y los [detalles por stack](docs/guia.md#detalles-stacks).

<a id="como-funciona"></a>

## 🔁 Cómo funciona

Cada idea pasa por estos pasos:

| Paso | Qué pasa | Comando |
|---|---|---|
| Entrevista | Le cuentas tu idea a un **entrevistador** (IA), que pregunta hasta que el alcance queda claro | `nexa task new` o `/nexa-new` |
| Spec | Un **redactor** (IA) escribe la spec, con criterios de aceptación | automático |
| Revisión de formato | `check-spec` revisa que la spec tenga todas sus partes, con reglas fijas, sin IA | automático |
| Revisión de contenido | El **revisor** (IA, en una sesión nueva) compara la spec con lo que acordaste en la entrevista | automático |
| Abrir el task | Con la spec aprobada: issue en GitHub o GitLab, rama y un `git worktree` aparte | automático |
| Preparación | Comprueba que esté unido [lo que el task necesita](docs/guia.md#dependencias) y trae lo último de la rama principal | `nexa task run` o `/nexa-run` |
| Implementación | El **coder** (IA) programa y hace commits en el worktree | automático |
| Verificación | `task check`: worktree limpio, commits, conflictos y pruebas, sin IA | automático |
| Code review | El **revisor** (IA, en una sesión nueva) compara el cambio contra la spec | automático |
| Pull Request | El PR, con el reporte de las verificaciones y, si el cambio se ve, [capturas](docs/guia.md#capturas) | automático |
| Merge | **Tú** unes el PR y el issue se cierra solo | GitHub o GitLab |

```mermaid
flowchart TD
    idea([💡 Tu idea]) --> plan[📐 Spec: entrevista + redactor]
    plan --> spec{check-spec}
    spec -- falta algo --> plan
    spec -- completa --> fiel{🔍 ¿Dice lo<br/>que acordaste?}
    fiel -- no --> plan
    fiel -- sí --> open[🗂️ Issue, rama y worktree]
    open --> coder[🤖 El coder programa]
    coder --> check{🧪 task check<br/>sin IA}
    check -- falla --> coder
    check -- pasa --> review{🔍 Revisor<br/>IA nueva}
    review -- no pasa --> coder
    review -- pasa --> pr([✅ Pull Request])
    pr --> you([👤 Tú decides si lo unes])
```

### Ejemplo de una corrida

```
Task #3: Agregar `removeGoal` para restar un gol marcado por error
  Worktree: ~/marcador-tasks/3-restar-goles
  Coder:    claude (hasta 15 min por intento, máximo 5 intentos)

Intento 1/5
  ▶ Coder programando...
    (28s)
  Control de calidad
    ✓ Es un task             #3 (task/3-restar-goles)
    ✓ Worktree limpio        todo está en commits
    ✓ Hay trabajo            2 archivos cambiados
    ✓ Commits convencionales 2 commits
    ✓ Sin conflictos         se une a origin/main sin conflictos
    ✓ test                   npm test · 0.4s
  Revisor (claude)
    ✓ CA-1   src/score.js:19-21 y el test '#3 CA-1: …'
    …
    ✓ CA-9   …
    ✓ PASA · commit 1c34fbf
  Publicar
  ✓ PR creado: feat: agregar `removeGoal` para restar un gol marcado por error

✓ ENTREGADO en 1 intento · https://github.com/<tú>/<repo>/pull/4
  Revisa el PR y únelo tú cuando te convenza: al unirlo se cierra el issue #3.
```

---

<a id="instalacion"></a>

## 📦 Instalación

### Lo que necesitas

- **Node.js 22** o más nuevo.
- **git 2.38** o más nuevo (nexa usa `git merge-tree --write-tree` para probar conflictos sin tocar tus archivos).
- La CLI de donde viven tus repos, con sesión iniciada:
  - **GitHub:** `gh` (`gh auth login`).
  - **GitLab** (gitlab.com o uno propio): `glab` (`glab auth login --hostname tu-gitlab.com`).
- Al menos un **agente de IA** instalado y con sesión: `claude`, `codex` u `opencode`.

### Instalar

nexa se instala como un clon de git **parado en una versión publicada**, en una carpeta solo para eso:

```bash
git clone https://github.com/aquinoaldair/nexa.git ~/.local/share/nexa
cd ~/.local/share/nexa
git checkout "$(git tag --list 'v*' --sort=-v:refname | head -1)"   # la versión más nueva
npm ci
npm run build
npm link          # deja el comando `nexa` disponible en toda la máquina

nexa --version
nexa agents test     # comprueba que tus agentes responden (llamada real a la IA)
nexa skills install  # opcional: /nexa-new, /nexa-run y /nexa-check en el chat de Claude Code y Codex
```

### Actualizar

```bash
nexa update --check   # ¿hay una versión nueva? muestra qué cambió, sin tocar nada
nexa update           # cambia a la versión nueva y actualiza las skills; si algo falla, regresa sola a la de antes
```

Las versiones y sus cambios están en [CHANGELOG.md](CHANGELOG.md).

---

<a id="guia-rapida"></a>

## 🚀 Guía rápida

**1. Conecta tu proyecto** (una sola vez). Debe ser un repo git con su remoto en GitHub o GitLab:

```bash
cd ~/mi-proyecto
nexa init        # reconoce el stack, crea .nexa.yml, agrega .nexa/ al .gitignore y ofrece comprobar los comandos detectados
git add .nexa.yml .gitignore && git commit -m "chore: configuración de nexa" && git push
```

**2. Cuéntale tu idea.** nexa te entrevista, escribe la spec y, en cuanto queda aprobada, abre el task: issue, rama y worktree.

En el chat de tu agente (con las skills instaladas):

```
/nexa-new poder restar un gol cuando se marcó por error
```

O en la terminal:

```bash
nexa task new "poder restar un gol cuando se marcó por error" --slug restar-goles
#  → spec aprobada, issue #3, rama task/3-restar-goles, worktree en ../<repo>-tasks/3-restar-goles/
```

Si el trabajo es grande, te propone [dividirlo en varios tasks](docs/guia.md#partes) y abre uno por parte.

No te pregunta antes de abrirlo. Si quieres cambiar algo de la spec, `nexa task edit 3` la actualiza en su rama y en el issue. Si prefieres revisarla antes de abrir, usa `--no-open` y ábrelo después con `nexa task open restar-goles`.

**3. Déjalo trabajar:** `/nexa-run 3` en el chat (te avisa cuando termina) o, en la terminal:

```bash
nexa task run 3
#  → la IA programa, nexa revisa, corrige si hace falta y abre el PR
```

**4. Revisa el PR (el MR en GitLab) y decide si lo unes.** 🎉

Después de unirlo, `nexa task clean` quita su worktree y sus ramas.

> 💡 **Recomendado:** en GitHub, en *Settings → General → Pull Requests*, deja solo **"Squash and merge"**, con *Default commit message* = *Pull request title*. Así cada task entra a `main` como **un solo commit**, con el título convencional que escribe nexa.
>
> En GitLab: en *Settings → Merge requests*, pon *Squash commits when merging* en **Require** y el *Squash commit message template* en `%{title}`.

---

<a id="equipos"></a>

## 👥 En equipo

| Si… | Usa | Qué cambia |
|---|---|---|
| Alguien que no programa (un PM, producto) crea los tasks | [`profile: product`](docs/guia.md#producto) en su config personal | Su entrevista no tiene tecnicismos y su `task open` no necesita el proyecto instalado. Las decisiones técnicas quedan anotadas en la spec para quien programa, que corre el task con `nexa task run` |
| Llevan las tareas en commander | [`commander:`](docs/guia.md#commander) en `.nexa.yml` | Al abrir cada task, nexa crea la tarea en el tablero con los datos de la spec, asignada a quien la programa, y le vincula la rama. Después la mueve a En progreso, Revisión y Hecho según avanza el task |

---

## 🧰 Comandos

| Necesito… | En la terminal | En el chat |
|---|---|---|
| Configurar un proyecto | `nexa init` | |
| Crear un task desde una idea | `nexa task new "<idea>"` | `/nexa-new <idea>` |
| Cambiar la spec de un task | `nexa task edit <número>` | |
| Ejecutar el ciclo completo | `nexa task run <número>` | `/nexa-run <número>` |
| Comprobar un task | `nexa task check [<número>]` | `/nexa-check <número>` |
| Entregar lo que corregiste a mano | `nexa task submit` (dentro del worktree) | |
| Ver el historial de un repo | `nexa task history` | |
| Ver cómo van todos tus proyectos | `nexa stats` | |
| Limpiar tasks terminados | `nexa task clean [<número>]` | |
| Ver la configuración final | `nexa config` | |

La [guía completa](docs/guia.md) incluye todos los comandos, configuración de roles y agentes, Docker, formato de specs, requisitos por stack y cómo contribuir. Las versiones están en el [changelog](CHANGELOG.md).

## 🛡️ Seguridad y límites

El coder puede ejecutar comandos con permisos amplios. El worktree mantiene separado el trabajo del task, **pero no es un sandbox**. Revisa la configuración, los comandos y las conexiones a bases de datos antes de usarlos. nexa solo puede ejecutar las comprobaciones que tu proyecto tenga configuradas; sin pruebas automáticas, la revisión de IA no sustituye su ejecución.

Consulta los [detalles de seguridad](docs/guia.md#seguridad) y las [limitaciones conocidas](docs/guia.md#limitaciones).

## 📄 Licencia

[MIT](LICENSE).
