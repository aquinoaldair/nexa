# Cambios en nexa

Cada versión, de la más nueva a la más vieja. Lo genera `npm run release` a partir de los commits.

## v0.31.0 — 2026-12-23

### Nuevo

- **tasks:** dividir trabajos grandes, respetar dependencias y partir de lo último de main (a6d64b4)

  Antes: si una idea era muy grande, el entrevistador proponía partirla, pero solo
  abría la primera parte: las demás se perdían en el chat. Un task podía correr
  aunque necesitara un PR que todavía no se unía. Y se programaba sobre el main que
  había al abrir el task, no sobre el de hoy.

  Ahora: con una sola entrevista, nexa abre un task por parte, en orden y con sus
  dependencias. Primero escribe y revisa todas las specs; si algo falla, el mismo
  comando sigue donde se quedó. Un cambio normal sigue siendo un solo task.

  La spec puede decir "Depende de": otro task, o un PR o MR de cualquiera. Se ve en
  el issue, en el PR y en commander, y task run no empieza hasta que esté unido a la
  rama base: dice cuál falta y qué hacer, sin quedarse esperando.

  Antes de la entrevista, nexa baja lo último de main a tu carpeta, sin tocar tus
  cambios. Antes de programar, lo une a la rama del task; si hay conflictos, los
  resuelve el coder, y si no pudo bajarlo, no empieza.

## v0.30.0 — 2026-12-23

### Nuevo

- **stats:** cómo van tus tasks en todos tus proyectos (8e6ea84)

  Antes: nexa task history solo veía un repo, y solo los intentos. Una corrida que
  no empezaba, una entrega con task submit o una spec corregida no dejaban rastro.
  Tampoco se sabía si los PRs entregados se unieron.

  Ahora: nexa stats junta los proyectos de tu máquina: corridas entregadas, tiempos,
  qué falla, por qué no empezó una corrida, cuántas specs no decían lo acordado y
  cuántos PRs se unieron. Los PRs se preguntan en ese momento a GitHub o GitLab;
  el resto sale del historial local. Si el historial no se puede escribir, el task
  sigue igual.

## v0.29.0 — 2026-12-23

### Nuevo

- **spec:** otra IA compara la spec con lo que acordaste en la entrevista (fb40996)

  Antes: nexa solo revisaba que la spec tuviera todas sus partes. Si al redactor
  se le olvidaba un acuerdo, o agregaba algo que nadie pidió, se programaba así.
  Y en el chat no se podía continuar una entrevista guardada.

  Ahora: el revisor compara la spec con la entrevista antes de abrir el task. Si
  falta o contradice algo, el redactor lo corrige; si no lo logra, nexa no publica
  nada y te muestra las diferencias. Con --chat --continue, la entrevista se
  retoma donde se quedó.

### Arreglos

- **run:** no repite un task terminado ni trabajo que ya está listo (a069e92)

  Antes: correr un task con el PR ya unido programaba otra vez y abría otro PR. Si
  solo fallaba abrir el PR, repetir el task ponía al coder a trabajar de nuevo. Y
  si el coder tocaba la spec y se le acababa el tiempo, se gastaba otro intento.

  Ahora: con el PR unido o cerrado, nexa no empieza. Si solo falla el PR, te da el
  comando que entrega sin programar otra vez. La spec se revisa también cuando se
  acaba el tiempo. Y al entregar dice qué no se comprobó, si actualizó un PR que
  ya existía, si faltan capturas y qué te toca revisar.

## v0.28.0 — 2026-12-23

### Nuevo

- **entrevista:** pregunta por los casos que cambian el resultado (4aef481)

  Antes: la entrevista podía cerrar sin aclarar límites, permisos o qué pasa si
  algo falla, y el redactor tenía que suponerlo.

  Ahora: pregunta por esos casos solo cuando aplican y el código no los responde.
  Antes de cerrar resume los casos especiales y señala las decisiones que se
  contradicen. El resumen no lleva contraseñas ni datos personales reales.

### Arreglos

- **run:** corre el task correcto, una vez a la vez y sin tocar tu trabajo (e248453)

  Antes: si la carpeta del task 13 tenía activa la rama del 14, nexa programaba
  el 14. Dos corridas del mismo task lanzaban dos coders en la misma carpeta. Y
  el coder empezaba aunque hubiera archivos tuyos sin commit.

  Ahora: nexa comprueba la rama antes de empezar, al terminar el coder y antes de
  publicar. Solo hay una corrida por task. Si hay cambios sin commit que pueden
  ser tuyos, los muestra y no empieza; los que dejó el coder en una corrida
  cortada los retoma solo. Al cerrar la terminal, el coder también se detiene.

  Los flujos de new, open y run tienen pruebas de punta a punta con el CLI real.

- **new:** respeta el borrador, no reusa una spec vieja y ve los tasks de otras máquinas (6ddfdd7)

  Antes: si pedías solo el borrador en el chat, nexa abría el issue de todos
  modos. Si el redactor no escribía nada, la spec anterior pasaba por nueva. Si
  otra persona acababa de subir un task con el mismo nombre, se abría otro. Y si
  solo fallaba el link en el issue, nexa recomendaba borrar un task completo.

  Ahora: --no-open se conserva hasta el final. La spec anterior no cuenta hasta
  que el redactor la escriba. Los nombres se comparan con las ramas que el remoto
  tiene en ese momento, y "ventas" ya no choca con "reporte-ventas". Si falla el
  link, nexa avisa y el task queda abierto.

## v0.27.0 — 2026-12-22

### Nuevo

- **capturas:** el PR muestra cómo se ve un cambio visual (a44e7a2)

  Antes: en un cambio de diseño, quien revisaba el PR tenía que bajar la rama
  y levantar la app para ver cómo quedó. Las capturas solo aparecían si el
  agente del chat decidía tomarlas, y se quedaban en la conversación.

  Ahora: si el proyecto tiene pruebas de navegador (e2e) y el cambio se ve,
  la spec trae una sección "Capturas" con las pantallas a mostrar. El coder
  las toma al final de cada intento, en computadora y celular, con la app y
  los datos de prueba. nexa revisa que sean imágenes de verdad y las pone
  arriba del PR, en "📸 Así se ve". En GitLab las sube al proyecto; GitHub no
  permite subirlas por API, así que el PR dice dónde quedaron. El comentario
  de commander dice cuántas trae el MR. Si faltan o se tomaron antes del
  último commit, el PR lo avisa; nunca bloquean.

## v0.26.1 — 2026-12-22

### Arreglos

- **skills:** /nexa-run termina cuando nexa entrega el PR (8a06c3e)

  Antes: al terminar nexa, el agente del chat podía quedarse vigilando el
  pipeline del PR con un comando en segundo plano, como si el task siguiera
  corriendo.

  Ahora: la skill le dice que su trabajo termina cuando nexa termina. Da el
  link del PR y se detiene; el resultado del pipeline lo ve el usuario en el PR.

## v0.26.0 — 2026-12-22

### Nuevo

- **commander:** mueve la tarea a En progreso, Revisión y Hecho (e19b670)

  Antes: nexa creaba la tarea en commander al abrir el task y ahí se quedaba,
  en Backlog, aunque el task se corriera, se abriera el MR o se uniera.

  Ahora: nexa mueve la tarea según avanza el task. Pasa a En progreso al
  empezar task run, a Revisión al abrir o actualizar el PR (con un comentario
  con su link) y a Hecho al limpiar con task clean un task con el PR unido.
  Encuentra la tarea por la línea "📋 Tarea en commander" del issue, así que
  funciona aunque el task lo haya abierto otra persona. Antes de moverla
  confirma que la tarea tenga vinculada la rama del task. Si commander falla,
  el task sigue igual y nexa solo avisa.

### Arreglos

- **commander:** reconoce la columna aunque commander escriba el estado con acentos (ec84fc2)

  Antes: commander devuelve el estado como "REVISIóN" y nexa lo comparaba
  con "REVISION": no se daba cuenta de que la tarea ya estaba en Revisión.
  Y si había comentario, la movía aunque ya estuviera en esa columna, así
  que task clean repetía el comentario de "PR unido".

  Ahora: nexa quita acentos y espacios antes de comparar. Si la tarea ya
  está en esa columna, no la toca ni la comenta otra vez.

- **commander:** task edit ya no borra la línea de la tarea en el issue (cd71315)

  Antes: task edit reescribía el issue con la spec nueva y borraba la línea
  "📋 Tarea en commander". Sin ella, nexa no encontraba la tarea y no la
  movía de columna. Además, si commander no devolvía la tarea, nexa la daba
  por buena.

  Ahora: task edit conserva la línea. Si aun así falta (alguien editó el
  issue), nexa busca la tarea entre las pendientes del proyecto que creó
  nexa. Solo mueve una tarea que tenga vinculada la rama del task.

## v0.25.0 — 2026-12-22

### Nuevo

- **commander:** crea la tarea en commander al abrir el task (bbc006e)

  Antes: después de abrir un task, la tarea en commander se creaba a mano,
  copiando el título, el alcance y los criterios de la spec.

  Ahora: los proyectos que lo piden (commander: en .nexa.yml, con el ID del
  proyecto y de quien lo programa) crean la tarea en commander al abrir cada
  task. El título, la descripción, el alcance y los criterios salen de la
  spec. nexa vincula la rama a la tarea y agrega al issue el link a la tarea.
  No usa IA: nexa le habla directo al servidor MCP de commander.

  La URL del servidor lleva la llave de cada persona: va en la config
  personal (~/.config/nexa/config.yml), en .nexa.yml se rechaza y nexa
  config la muestra oculta. Si commander falla o alguien no tiene la URL,
  el task queda abierto igual y nexa solo avisa.

## v0.24.1 — 2026-12-22

### Arreglos

- **spec:** revisión manual solo cuando el cambio toca cómo se ve algo (a08d829)

  Antes: todo lo que solo se comprueba viéndolo iba a "Revisión manual",
  aunque el cambio solo pusiera un dato dentro de algo que ya se ve bien.
  Por ejemplo, marcar con X una casilla "NO" que ya existe en un PDF
  terminaba en "abrir el PDF y ver que las X se vean bien", aunque la X
  usa el mismo estilo que la de "SÍ", que ya se ve bien. Era trabajo de
  más para quien une el PR.

  Ahora el entrevistador y el redactor solo piden revisión manual cuando
  el cambio crea o modifica cómo se ve algo: un diseño, un estilo, una
  posición nueva. Si solo cambia qué datos aparecen dentro de algo que ya
  existe, basta con la prueba del dato. Si el resumen trae una revisión
  así, el redactor no la pone y lo dice en una línea en "Supuestos". La
  regla es la misma con o sin pruebas de navegador.

## v0.24.0 — 2026-12-22

### Nuevo

- **profile:** las decisiones técnicas sin confirmar llegan a Supuestos (1704e56)

  Antes: con profile: product, el entrevistador tomaba solo las
  decisiones técnicas y las anotaba en el resumen como su
  recomendación. Pero el redactor no tenía una regla para ellas: podían
  quedar en la spec como si alguien las hubiera aprobado, y quien
  programa no sabía cuáles revisar.

  Ahora el entrevistador marca cada decisión técnica que tomó solo con
  "(sin confirmar)", y el redactor las pone todas en "Supuestos" de la
  spec. Quien programa las ve en el issue antes de correr el task. Lo que
  decidió la persona (qué debe pasar, para quién, qué queda fuera) no va
  ahí, porque ya está acordado. Los dos textos usan la misma marca.

  Con profile: dev, la entrevista y el redactor quedan igual que antes.

## v0.23.0 — 2026-12-22

### Nuevo

- **task-new:** abre el task en cuanto la spec queda aprobada (0a4ad35)

  Antes: al terminar la entrevista y aprobarse la spec, nexa preguntaba
  "¿Lo abro ya?". Desde el chat, el agente preguntaba lo mismo y luego
  corría la skill /nexa-open. Era un paso de más: si la spec necesita un
  ajuste, `nexa task edit <número>` ya la cambia en su rama y en el issue.

  Ahora task new (y /nexa-new) escribe la spec y, si queda aprobada,
  abre el task sin preguntar: issue, rama y worktree (con profile:
  product, el issue y la rama con la spec). Si check-spec deja
  advertencias, las muestra, lo abre igual y sugiere task edit. task
  edit de un borrador también lo abre al aprobarse la spec.

  - La skill /nexa-open ya no existe: `nexa update` la quita de tus
    agentes. El ciclo desde el chat es /nexa-new → /nexa-run.
  - `--no-open` sigue: deja solo el borrador, para revisarlo antes, y
    luego `nexa task open <nombre>` lo abre. `--open` desaparece, porque
    ya es lo normal.

## v0.22.0 — 2026-12-22

### Nuevo

- **profile:** perfil para quien no programa, con entrevista sin tecnicismos (3fda351)

  Antes: nexa suponía que quien crea el task también lo programa. La
  entrevista podía hablar de tablas, rutas o login y pedir decisiones
  técnicas, y task open preparaba el worktree y corría el setup en la
  máquina de quien lo abría. Para un PM eso era agobiante y, sin el
  proyecto instalado, el setup fallaba.

  Ahora, con `profile: product` en la config personal
  (~/.config/nexa/config.yml):
  - La entrevista (task new, /nexa-new y task edit) habla de la tarea
    con las palabras de quien usa la app: pantallas, botones, mensajes.
    No pide decisiones técnicas: el entrevistador las toma con lo que ve
    en el código y las deja anotadas para quien programa.
  - task open crea el issue y sube la rama con la spec, sin worktree ni
    setup. No hace falta tener el proyecto instalado.
  - Quien programa corre `nexa task run 12` como siempre: si en su
    máquina el task no tiene worktree, nexa lo crea desde la rama y corre
    el setup. task edit también lo crea si hace falta.

  El perfil es de cada persona: en .nexa.yml se rechaza con un mensaje
  que dice dónde va. Sin el perfil (o con `profile: dev`), la entrevista
  y task open quedan exactamente igual que antes. La guía explica el
  flujo en docs/guia.md#producto.

### Mejoras

- **terms:** términos de ingeniería en lugar de la metáfora de obra (e9f9c20)

  Antes: nexa explicaba todo con una obra de construcción. El plano era la
  spec, el dibujante quien la escribe, la mesa de trabajo el worktree, el
  inspector el revisor y "encaja con la obra" la revisión de conflictos.
  Un dev tenía que traducir cada término, también en los errores ("No
  encuentro la mesa de trabajo del task #3"), y los textos no coincidían
  con los nombres reales: spec.md, specs/, check-spec, spec_writer,
  reviewer, git worktree.

  Ahora nexa usa los términos que un dev ya conoce, en sus mensajes, el
  README, los prompts de los agentes y las skills:
  - plano → spec
  - dibujante / dibujar el plano → redactor / escribir la spec
  - mesa de trabajo → worktree
  - inspector → revisor
  - "Encaja con la obra" → "Sin conflictos" (y choques → conflictos)
  - "Mesa ordenada" → "Worktree limpio"
  - hacer oficial un plano → abrir el task
  Se quedan igual entrevista, borrador, coder y task.

  La tabla de "Cómo funciona" del README describe los pasos reales
  (entrevista, spec, revisión de formato, abrir el task, implementación,
  verificación, code review, PR y merge), sin la obra. Los commits que
  nexa crea dicen "docs(spec): spec del task #N".

  En los prompts solo cambian palabras: las reglas y el formato de la spec
  son los mismos. El hueco {{archivo_plano}} ahora es {{archivo_spec}}.
  El historial guarda los nombres nuevos de las revisiones desde ahora;
  las corridas viejas conservan los anteriores. Los comentarios del
  .nexa.yml de un proyecto se actualizan con nexa init --force.

## v0.21.0 — 2026-12-17

### Nuevo

- **skills:** arma un task nuevo desde el chat con /nexa-new (757da83)

  Antes: para planear un task había que ir a la terminal y correr
  nexa task new. nexa abría una sesión aparte del planner para la
  entrevista, que empezaba de cero aunque ya hubieras platicado la idea
  con tu agente en el chat. Las skills cubrían open, run y check, pero no
  new, porque esa sesión interactiva no cabe dentro de un chat.

  Ahora /nexa-new <idea> hace la entrevista en el mismo chat:
  - El agente le pide la guía a nexa (nexa task new "<idea>" --chat).
    nexa prepara el borrador e imprime las mismas instrucciones del
    planner, sin abrir otra sesión. nexa sigue siendo la fuente de la
    verdad: la skill no copia la guía.
  - El agente te entrevista ahí mismo y aprovecha lo que ya platicaron:
    no vuelve a preguntar lo que ya está dicho.
  - Guarda el resumen, y nexa dibuja y revisa el plano con
    --reuse-interview.
  - El agente te muestra los criterios y te pregunta si lo abre. Solo si
    dices que sí corre nexa task open.

  Así todo el ciclo se hace desde el chat: /nexa-new → /nexa-open →
  /nexa-run. La entrevista la hace el agente de tu sesión; el plano, el
  coder y el inspector siguen usando tus roles.

  Además, un borrador sin resumen ni plano (una entrevista que no
  terminó) ya no pide --force para empezar de nuevo: no hay nada que
  perder.

  Probado con Claude Code en un proyecto de prueba: /nexa-new leyó el
  código, hizo dos preguntas con su recomendación, propuso seis resultados
  y lo que queda fuera. Al confirmar, guardó el resumen, nexa aprobó el
  plano con seis criterios sin advertencias y el agente preguntó si lo
  abría.

## v0.20.0 — 2026-12-17

### Nuevo

- **skills:** usa nexa desde el chat de tu agente (24df102)

  Antes: para usar nexa había que ir a la terminal y escribir cada
  comando. Si estabas platicando con Claude Code o Codex, tenías que salir
  del chat, correr nexa task open o nexa task run, esperar y volver a
  contarle al agente qué pasó.

  Ahora `nexa skills install` le enseña a tu agente tres comandos:
  - /nexa-open <borrador>: hace oficial un plano aprobado (issue, rama y
    mesa de trabajo). Si no dices el nombre, busca los borradores.
  - /nexa-run <número>: corre el task en segundo plano y avisa al
    terminar, con el link del PR o con lo que falló. Nunca une el PR.
  - /nexa-check <número>: el control de calidad sin IA, resumido en pocas
    líneas.
  También funcionan en tus palabras ("corre el task 12 con nexa").

  Las skills siguen el formato abierto de Agent Skills (SKILL.md). nexa
  las instala en cada agente que tengas: Claude Code (~/.claude/skills) y
  Codex (~/.agents/skills); para otro, con --dir. Cada una lleva la marca
  de nexa con su versión: nexa solo toca las suyas, nexa update las cambia
  por las de la versión nueva y `nexa skills remove` las quita.

  nexa task check acepta el número del task (nexa task check 12), así se
  puede revisar un task desde el repo sin entrar a su mesa.

  Probado con Claude Code: /nexa-check 1 en un proyecto de prueba corrió
  nexa task check 1 --json y resumió el veredicto. Con Codex, $nexa-check 1
  encontró la skill y el comando, pero dentro de su sandbox Node marca
  como error (EPERM) todo programa que lanza y no hay red; por eso las
  skills piden correr nexa fuera del sandbox.

## v0.19.0 — 2026-12-16

### Nuevo

- **init:** arregla los scripts que usarían tu base de desarrollo (1f55250)

  Antes: desde la v0.18.0 cada task prueba con su propia copia de la base,
  pero un script que lanza sus propios contenedores con la red escrita a
  mano (por ejemplo unas pruebas de navegador con
  `docker run --network tienda_default`) seguía usando tu base de
  desarrollo. nexa no avisaba, y dos tasks volvían a pisarse la base sin
  que nadie se enterara. Había que encontrar y cambiar la línea a mano.

  Ahora nexa init sigue cada comando hasta los scripts que corre (npm run
  e2e → package.json → scripts/e2e.sh) y busca en ellos la red de los
  servicios que se copian. Te muestra el antes y el después:

    antes:  RED=tienda_default
    ahora:  RED="${NEXA_DOCKER_NETWORK:-tienda_default}"

  y lo cambia si le dices que sí (Enter). En un task, el script usa la red
  de su copia; si lo corres a mano, la de siempre. El cambio queda sin
  commit para que lo revises con git diff.

  - Cambia scripts .sh y scripts de package.json (sin reformatear el
    archivo). Respeta comillas, comentarios y lo que ya está cambiado.
  - Lo que no puede cambiar con seguridad (un Makefile, donde $ se escribe
    $$, o la red dentro de sh -c '…') solo lo muestra, con qué poner.
  - Sin terminal interactiva, solo avisa.

  Probado en un clon de BinniTaxi con el script viejo: init propuso y
  aplicó el mismo cambio que se había hecho a mano, y una segunda corrida
  ya no encontró nada.

## v0.18.0 — 2026-12-16

### Nuevo

- **docker:** una base de datos propia para cada task (0cd62be)

  Antes: todos los tasks usaban la misma base de pruebas, la de tu Docker
  Compose. Al arrancar, las pruebas vacían su base (RefreshDatabase,
  migrate:fresh), así que si dos tasks probaban al mismo tiempo, uno le
  borraba las tablas al otro. nexa marcaba fallas que el coder no causó y
  gastaba intentos en corregirlas. Además había que tener la base de
  desarrollo encendida y la base de pruebas creada a mano, y las pruebas
  podían alcanzar tu base de desarrollo.

  Ahora, si las pruebas hablan con un servicio de Docker Compose
  (DB_HOST=db), cada task usa su propia copia de ese servicio:
  - nexa la levanta con el mismo compose.yaml del proyecto, bajo otro
    nombre de proyecto (<proyecto>-nexa-<task>): la misma imagen y las
    mismas credenciales.
  - Arranca vacía, en una red que solo ve ese task, y se llama igual (db).
    El proyecto no cambia nada y tu base de desarrollo es inalcanzable.
  - Le quita lo que chocaría con tu entorno encendido: puertos publicados,
    container_name y los volúmenes de datos (un bind mount de datos haría
    que la copia abriera los archivos de tu base).
  - Crea las bases que piden las pruebas con las credenciales de la propia
    imagen (PostgreSQL y MySQL/MariaDB); nexa nunca ve contraseñas.
  - task run la levanta antes del coder, que también corre las pruebas, y
    los intentos la comparten. task check e init la piden al llegar a las
    pruebas. Se borra al terminar, también con Ctrl+C, y task clean borra
    la que haya quedado.
  - Los scripts que lanzan sus propios contenedores, como unas pruebas de
    navegador, reciben la red de la copia en $NEXA_DOCKER_NETWORK.
  - El coder sabe que sus pruebas usan su copia y no la base de desarrollo.

  nexa init lo escribe en .nexa.yml como docker.services y
  docker.databases, en lugar de la red compartida. Con la base en compose,
  init ya no rechaza pruebas que usarían el nombre de la base de
  desarrollo, porque solo tocan la copia.

  Probado con dos tasks de BinniTaxi corriendo task check al mismo tiempo,
  cada uno con su copia de PostgreSQL: pruebas de PHP, de Vitest y de
  navegador en verde en los dos. Al terminar no quedaron contenedores,
  redes ni volúmenes, y la base de desarrollo no se tocó. Con MySQL (el de
  tienda) la copia arrancó en 16 s junto al MySQL de desarrollo encendido,
  sin chocar por nombre ni puerto.

## v0.17.0 — 2026-12-16

### Nuevo

- **init:** qué comprueba nexa y el task que agrega lo que falta (af5153e)

  Antes: en un proyecto sin pruebas, init daba un aviso suelto ("No encontré
  pruebas…") y no decía nada del lint ni de las pruebas de navegador.
  Después nadie lo volvía a recordar: un PR sin pruebas se veía igual que
  uno probado, aunque su ✅ fuera solo la opinión de la IA.

  Ahora init cierra con un resumen de lo que nexa comprueba antes de
  entregar cada task (setup, build, test, e2e, lint): qué gana el dev con
  cada pieza y qué pierde sin ella. Para cada pieza que falta, recomienda el
  task que la agrega, listo para copiar en `nexa task new`. Ese task
  termina poniendo su comando en .nexa.yml, así que las pruebas nuevas se
  corren desde el mismo PR.

  - Cada receta sabe qué recomendar para su stack: Pest en Laravel (con una
    base solo para pruebas), Vitest y Playwright en un front, ESLint,
    pytest y Ruff en Python, flutter_test en Flutter.
  - Las pruebas de navegador solo se recomiendan si hay páginas.
  - Con PHP en Docker, el comando recomendado ya va con {docker}.
  - Las pruebas del servidor y las del front son dos tasks; si ya hay unas,
    el resumen marca test como incompleto y dice cuáles faltan.
  - Un proyecto no reconocido recibe una recomendación genérica, y el aviso
    aclara que nexa funciona igual, pero solo con la opinión del revisor.

  Los PR también lo dicen:
  - Sin `test:`, el PR abre con "⚠️ Sin pruebas automáticas: nadie corrió
    este código, solo lo revisó la IA", antes de que alguien lo una.
  - Si trae revisiones manuales y no hay pruebas de navegador, dice que con
    `e2e:` nexa las haría.
  - `nexa task check` explica qué significa que test no esté configurado.

  Arreglos:
  - "busqué PHPUnit ni Pest" ahora dice "busqué PHPUnit y Pest".
  - Cuando falta docker y PHP corre en Docker, el aviso ya no dice "nexa
    corre los comandos aquí, no dentro de Docker".

## v0.16.0 — 2026-12-16

### Nuevo

- **docker:** PHP corre en la imagen del proyecto, igual que en producción (06496fb)

  Antes: si el proyecto tenía Docker Compose, solo las pruebas podían correr
  en Docker, y solo cuando hablaban con un servicio (DB_HOST=db) o no había
  php en tu máquina. composer install, Pint y php artisan corrían con el PHP
  de tu máquina, que casi nunca es el de producción. Así, un composer.lock
  resuelto en tu máquina podía no instalar en producción, faltaban
  extensiones (había que instalar php8.4-zip) y unas pruebas en verde no
  garantizaban nada.

  Ahora: si Docker Compose tiene un servicio de PHP que monta la carpeta,
  nexa init escribe una sección docker: en .nexa.yml (la imagen y su
  carpeta) y pone {docker} delante de cada paso de PHP: composer, php,
  vendor/bin/. nexa cambia {docker} por un docker run desechable:
  - con tu usuario, para que vendor/ y las cachés queden a tu nombre;
  - con la mesa del task montada;
  - sin el entrypoint de la imagen (se activa con entrypoint: true);
  - con la caché de composer de tu máquina, así una mesa nueva instala en
    segundos.
  node y npm siguen en tu máquina.

  Lo que cambia con eso:
  - Las pruebas corren con -d memory_limit=-1: las imágenes de PHP no traen
    php.ini y se quedan sin memoria con 128 MB.
  - La red de compose solo se agrega si las pruebas hablan con un servicio.
  - init avisa si falta la imagen y deja de pedir extensiones de PHP en tu
    máquina.
  - El coder recibe los comandos ya expandidos, más el prefijo para
    cualquier otro comando de PHP (composer require, php artisan make:…).
  - El aviso de dependencias del PR trae el composer install con su docker
    run, listo para copiar.

  Probado en una copia de tienda-v2 (PHP 8.3.14 en la imagen, 8.4 en la
  máquina): setup en 6 s y 63 pruebas en verde dentro de la imagen. En
  BinniTaxi, con PostgreSQL en la red de compose: 13 pruebas de PHP y 8 de
  Vitest.

## v0.15.0 — 2026-12-16

### Nuevo

- **forge:** issues y PRs en GitHub o en GitLab (709887a)

  Antes, nexa solo hablaba con GitHub: `task open`, `task submit`, `task edit`
  y `task clean` llamaban a `gh` directo. En un proyecto alojado en GitLab
  (como el GitLab propio de una empresa) no se podía abrir ni entregar un task.

  Ahora cada proyecto tiene una forja: GitHub o GitLab (gitlab.com o uno
  propio). El issue y el PR (MR en GitLab) van ahí, y el número del task es el
  que devuelve esa forja (en GitLab, el iid que se ve en la página).

  - Cuál es: `forge: github | gitlab` en .nexa.yml. Si falta, nexa la deduce
    del remoto origin; un GitLab con otro nombre (vcs.empresa.com) no se puede
    adivinar, y `nexa init` lo deja comentado y avisa que hay que escribirlo.
  - GitHub sigue con los mismos comandos de `gh`.
  - GitLab usa la API REST a través de `glab api`, con el host y la ruta del
    proyecto sacados del remoto origin, para que un GitLab propio funcione
    igual que gitlab.com. La sesión es la de glab; nexa no guarda tokens.
  - `nexa init` escribe `forge:` y avisa si falta la CLI (gh o glab).
  - Cada forja es un archivo en src/forge/, con sus pruebas.

### Arreglos

- **forge:** GitLab propio detectado por la sesión de glab, y "MR" en los mensajes (6515bcf)

  Probado contra un GitLab propio de verdad: issue, plano, MR, volver a
  entregar (actualiza el mismo MR) y task clean funcionaron. Quedaban dos
  detalles:

  - `nexa init` no podía saber que vcs.empresa.com es un GitLab, porque el
    nombre no lo dice, y dejaba `forge:` comentado. Ahora, si glab (o gh, para
    un GitHub Enterprise) tiene sesión en ese host, lo detecta solo.
  - En GitLab, algunos mensajes seguían diciendo "PR" ("PR #1 abierto",
    "Revisa el PR"). Ahora dicen "MR".

## v0.14.0 — 2026-12-16

### Nuevo

- **init:** comprobar también build y lint, no solo las pruebas (82a8227)

  Antes, `nexa init` solo corría las pruebas para comprobarlas. Si el lint ya
  fallaba en tu carpeta (en tienda-v2, Pint marcaba 39 archivos viejos), nadie
  se enteraba hasta el primer task: cada intento del coder fallaba por
  archivos que ni tocó.

  Ahora init corre build, lint y pruebas una vez (con una sola pregunta). Si
  alguno ya falla, lo dice y explica qué hacer: arreglarlo primero o comentar
  ese comando en .nexa.yml. Una salida de una sola línea enorme, como el JSON
  de Pint, se recorta para que quepa en la terminal.

- **init:** avisar de extensiones de PHP que faltan en tu máquina (517b1dc)

  Antes, si el proyecto pedía una extensión de PHP que tu máquina no tenía
  (por ejemplo zip, que Filament necesita a través de openspout), `nexa init`
  no decía nada: el setup de cada task fallaba en `composer install` y había
  que descubrir por qué a mano.

  Ahora las recetas de PHP leen qué extensiones pide el proyecto (su
  composer.json y cada paquete de composer.lock) y `nexa init` las compara con
  las de tu PHP (`php -m`). Si falta alguna, avisa cuál, qué paquete la pide y
  el `sudo apt install php8.4-…` que la trae.

- **init:** una receta por stack, y proyectos de Python (ac7668e)

  Antes, lo que nexa sabía de cada stack estaba repartido en cuatro archivos
  (la detección, el aviso de dependencias del PR, la huella del setup...):
  enseñarle un stack nuevo obligaba a tocarlos todos. Y un proyecto de Python
  no se reconocía: `nexa init` decía "No reconocí el tipo de proyecto".

  Ahora cada stack es una receta en src/recipes/, un archivo con todo lo que
  nexa sabe de él: cómo reconocerlo, qué comandos proponer y qué archivos
  obligan a reinstalar. Una receta es una función pura: mira el proyecto solo
  para leer (y sin salir de su carpeta) y devuelve datos. Una prueba falla si
  una receta importa algo de fuera o usa process, fetch, require o eval. Así,
  revisar un PR con una receta nueva es revisar los comandos que propone.

  La primera receta nueva es Python, con pip, uv o poetry según el lockfile:
  - setup crea el entorno virtual e instala (`uv sync --locked`,
    `poetry install` o `python3 -m venv .venv` + `pip install`), y hace que
    git ignore .venv si el proyecto no lo ignora;
  - `pytest` y `ruff` corren dentro del entorno, solo si están en las
    dependencias: un test_algo.py suelto puede ser un script que llama a un
    servicio de verdad;
  - avisa si git no ignora __pycache__/.

  Los demás proyectos detectan lo mismo que antes.

### Arreglos

- **init:** en Laravel 6, vendor/bin/phpunit en vez de php artisan test (a993639)

  Antes, en un proyecto Laravel 6 (con nunomaduro/collision 3), `nexa init`
  proponía `php artisan test`, que no existe hasta Laravel 7: las pruebas
  fallaban desde el primer intento sin que fuera culpa del código.

  Ahora `php artisan test` solo se propone con collision 4 o más nueva (la
  que lo trae); antes de eso se usa `vendor/bin/phpunit` (o Pest) directo.

## v0.13.2 — 2026-12-15

### Arreglos

- **spec:** planos más cortos: un criterio por comportamiento y supuestos que importan (72d0a7a)

  Los planos salían más largos que el trabajo: el del task #9 de BinniTaxi
  (un enlace y una página vacía) tenía 11 criterios y 1,673 palabras para 80
  líneas de código. Tres causas, y sus arreglos:

  - El dibujante repetía un comportamiento por dispositivo y por nivel de
    prueba. Ahora escribe un criterio por comportamiento, lo cubre con la
    prueba más barata que lo demuestre (servidor, front o navegador) y no
    escribe criterios sobre nombres internos que nada usa.
  - "Supuestos" mezclaba decisiones con notas técnicas y frases como "todas
    las rutas existen". Ahora solo lleva decisiones que alguien podría querer
    cambiar; las notas técnicas van a "Contexto del código".
  - El entrevistador anotaba con la persona en qué archivo iba cada prueba.
    Ahora habla de resultados en palabras de persona; el archivo, la
    herramienta y el nivel de cada prueba los elige el dibujante.

  Redibujado con la misma entrevista del #9: de 11 a 8 criterios, de 1,673 a
  1,344 palabras y de 6 a 2 supuestos, los dos decisiones reales.

## v0.13.1 — 2026-12-14

### Arreglos

- **init:** sumar las pruebas del front a las del servidor (a08ee85)

  En un proyecto Laravel + Vue, nexa init elegía un solo comando de pruebas:
  si encontraba Pest o PHPUnit, ignoraba el npm test del proyecto aunque
  existiera, así que las pruebas del front (Vitest, Jest…) nunca se corrían
  en task check. Ahora se suman en ese orden, primero las del servidor y
  luego las del front: test queda como "php artisan test && npm test" (o el
  comando de Docker que corresponda, seguido de npm test).

## v0.13.0 — 2026-12-14

### Nuevo

- **task:** pruebas de navegador en el plano, el coder y el check (dd7359b)

  Antes, nadie en nexa veía la página: todo lo visual (que aparezca un menú,
  que un botón lo abra, que la consola no tenga errores) terminaba como
  revisión manual para la persona. Ahora .nexa.yml acepta commands.e2e, el
  comando de pruebas de navegador del proyecto (Playwright, Cypress…), y
  cuando existe cambian las reglas de todos los roles. El entrevistador y el
  dibujante convierten en criterios lo que se ve o se hace en la página, y
  dejan la revisión manual solo para gustos que ninguna prueba mide (si un
  color se ve bien). El coder escribe pruebas de navegador para esos
  criterios, task check las corre después de test, y el inspector las acepta
  como evidencia. check-spec ya no rechaza criterios "en el navegador" en
  esos proyectos, y avisa si un pendiente manual parece comprobable con una
  prueba (probado con la lista real del task #7 de BinniTaxi: avisa de 4 de
  5; el que queda es un gusto). nexa init detecta Playwright o Cypress y usa
  el script e2e del proyecto si existe. Sin commands.e2e, todo sigue igual.

## v0.12.0 — 2026-12-14

### Nuevo

- **config:** esfuerzo configurable por rol (cd2c373)

  nexa solo dejaba elegir el modelo de cada rol; el esfuerzo (cuánto razona la
  IA) era siempre el del agente. Ahora cada rol acepta effort (minimal, low,
  medium, high, xhigh o max) en la config global o en .nexa.yml, igual que el
  modelo. Por defecto la entrevista y el plano piensan más (xhigh), porque son
  lo que más pesa en que un task salga bien a la primera, y el coder y el
  inspector usan high. Cada agente lo recibe con su propio flag: claude con
  --effort y codex con -c model_reasoning_effort; opencode lo lleva en el
  modelo, así que ahí se ignora el de fábrica. Un nivel mal escrito es error al
  cargar la config, porque claude ignora en silencio un esfuerzo que no conoce.
  nexa agents list muestra el agente, modelo y esfuerzo de cada rol, task run y
  submit lo muestran al trabajar, y el historial anota el esfuerzo del coder.
  Si tu config global tiene plantillas viejas sin {effort_flag}, el esfuerzo de
  fábrica no se aplica; vuelve a generarla o agrega {effort_flag} y effort_flag.

## v0.11.0 — 2026-12-14

### Nuevo

- **task:** nexa task edit para cambiar el plano de un task (d4bdc7d)

  Para cambiar un plano solo había salidas a medias: con un borrador, volver a
  dibujarlo con la misma entrevista o empezar la entrevista de cero; con un
  task ya abierto, editar el spec en la rama, hacer commit y actualizar el
  issue a mano. Ahora nexa task edit retoma la entrevista: el entrevistador lee
  lo acordado y el plano, pregunta qué quieres cambiar, platica solo de eso y
  reescribe el resumen. Después el dibujante rehace el plano y check-spec lo
  revisa. Si es un borrador (por nombre), pregunta si lo abres, como task new.
  Si el task ya está abierto (por número), la plática y el dibujante trabajan
  dentro de su mesa, viendo el código que ya se hizo; nexa hace commit del
  plano nuevo en la rama, lo sube y actualiza el título y el cuerpo del issue,
  y el siguiente task run ajusta el código y el PR. Con el PR unido o cerrado
  no se edita y te dice qué hacer. --sin-entrevista solo rehace el plano, por
  ejemplo si editaste entrevista.md a mano.

## v0.10.0 — 2026-12-14

### Nuevo

- **task:** task new pregunta si abrir el task al aprobarse el plano (5e3a36b)

  Después de task new había que correr nexa task open a mano, aunque casi
  siempre era lo siguiente. Ahora, al aprobarse el plano, task new muestra el
  título de cada criterio (no solo CA-1, CA-2...) y cuántos pendientes hay de
  revisión manual, y pregunta "¿Lo abro ya?": con Enter corre task open en ese
  momento. Si contestas que no, el borrador queda como antes para revisarlo o
  editarlo. Si check-spec dejó advertencias, Enter es "no". --open lo abre sin
  preguntar y --no-open solo deja el borrador. La pregunta de sí/no ahora es
  una sola para todos los comandos (task clean la usa también).

## v0.9.1 — 2026-12-13

### Arreglos

- **task:** no pedir pruebas que no hacen falta y título del PR según el cambio (be9efa3)

  En el task de fijar el nombre en package.json, el entrevistador propuso una
  prueba que solo leía el archivo, el dibujante la volvió un criterio ("la suite
  pasa, incluidas las pruebas nuevas") y el coder, que tiene prohibido escribir
  pruebas que leen archivos, no la escribió: el inspector lo rechazó y se gastó
  un intento. Ahora ninguno pide pruebas cuando el cambio es el contenido de un
  archivo (un nombre o una opción de configuración): el inspector lo comprueba
  leyendo el archivo, y nexa ya corre build y pruebas en cada intento. Si el
  plano aun así pide una prueba de forma explícita, el coder la escribe.

  También: el título del PR decía "test:" cuando el cambio era chore y las
  pruebas solo lo acompañaban; ahora test solo gana si el PR es solo de
  pruebas. Y el ejemplo de Docker del aviso de dependencias usa el comando que
  de verdad cambió (npm ci, no composer install).

## v0.9.0 — 2026-12-13

### Nuevo

- **task:** nexa task clean para quitar los tasks terminados (4aa55da)

  Después de unir un PR quedaban la mesa de trabajo, la rama local y la rama en
  GitHub, y había que borrarlas a mano con cuatro comandos de git. Ahora
  nexa task clean muestra cada task con el estado de su PR y limpia los que ya
  se unieron, preguntando antes. Con un número (nexa task clean 5) también
  limpia uno cerrado sin unir o sin PR, avisando que ese trabajo se pierde.
  Nunca toca un task con el PR abierto, con cambios sin commit, con commits que
  no están en el PR, ni la mesa en la que estás parado.

## v0.8.0 — 2026-12-13

### Nuevo

- **release:** notas de versión con la explicación de cada cambio (2dfcc0d)

  El CHANGELOG solo tenía el título de cada commit, y con eso no se entendía qué
  pasaba antes ni qué cambia. Ahora cada cambio lleva debajo el cuerpo de su
  commit (sin las firmas como Co-Authored-By), y nexa update lo muestra igual.
  Las notas de las versiones anteriores se regeneraron con el mismo formato y
  sus mismas fechas; los commits que no tenían cuerpo quedan solo con su título.

- **pr:** avisar qué instalar después de unir un PR que cambia dependencias (698ff5f)

  Al unir un PR llega el código nuevo, pero no sus librerías: en la carpeta
  principal la app fallaba (por ejemplo "Class HandleInertiaRequests does not
  exist") hasta correr composer install a mano. Ahora, si el PR cambia archivos
  de dependencias, la "Revisión manual" del PR empieza con lo que hay que
  instalar: el instalador de cada ecosistema que cambió (composer install,
  npm ci, pnpm install, flutter pub get...), que reinicies el servidor de
  desarrollo si cambió JavaScript, y que lo corras dentro del contenedor si el
  proyecto usa Docker. Nunca repite el setup completo: pasos como
  cp .env.example .env borrarían tu .env real.

## v0.7.1 — 2026-12-13

### Arreglos

- **spec:** criterios sobre qué debe pasar y pruebas que ejecutan el código (d30d6b6)

  En el primer task real, el plano salió con 17 criterios, muchos sobre cómo
  está escrito el código ("app.js llama a createInertiaApp"), y el coder, con
  la regla "una prueba por criterio", escribió pruebas que leen archivos del
  proyecto para buscar texto: frágiles y sin probar comportamiento. Ahora el
  dibujante escribe pocos criterios sobre qué debe pasar, el coder solo prueba
  comportamiento ejecutando el código, el inspector señala las pruebas que leen
  archivos, y check-spec avisa si la mayoría de los criterios son "se lee…".

## v0.7.0 — 2026-12-13

### Nuevo

- **spec:** criterios que se comprueban sin una persona y revisión manual en el PR (5f6b22c)

  El dibujante pedía criterios comprobables "viendo o midiendo algo", y así
  salían criterios como "abrir el navegador y revisar la consola", que ni las
  pruebas ni el inspector pueden comprobar: se marcarían no cumplidos en cada
  intento. Ahora check-spec rechaza criterios que dependan del navegador, las
  herramientas de desarrollador o una revisión a mano (y el dibujante se corrige
  solo), el entrevistador y el dibujante los separan en una sección opcional
  "Revisión manual", y el PR la muestra como lista de pendientes para ti.

## v0.6.0 — 2026-12-12

### Nuevo

- **init:** detectar si las pruebas corren en Docker y comprobar el comando (b5dbfa2)

  Si phpunit.xml hace hablar a las pruebas con un servicio de Docker Compose
  (DB_HOST=db), o no hay php en la máquina, nexa init arma el docker run con los
  datos de docker compose config (imagen, red, carpeta, usuario y HOME del
  servicio que monta la carpeta) y monta "$PWD" para probar el código de la
  mesa. Nunca propone pruebas que usarían la base de desarrollo, y al final
  ofrece correrlas una vez para comprobar el comando. Los comandos del proyecto
  reciben PWD = la carpeta donde corren.

## v0.5.0 — 2026-12-12

### Nuevo

- **init:** recetas por stack que reconocen el proyecto y avisan lo que falta (73fcaa0)

  nexa init ahora dice qué stack detectó (Laravel 12, React + Vite, Flutter...),
  solo propone comandos que existen (php artisan test solo con PHPUnit o Pest y
  collision, Pint si está instalado, flutter test solo con carpeta test/), arma
  el .env de la mesa desde .env.example y avisa lo que falta: pruebas, una base
  de datos de verdad en las pruebas y herramientas que no están en la máquina.

### Arreglos

- **check:** quitar los colores de la terminal de la salida de los comandos (a1b2180)

  php artisan test y Docker mandan códigos de color aunque no haya terminal:
  ensuciaban los logs y escondían los fallos del resumen (un FAILED pintado de
  rojo no empieza con FAILED).

- **update:** avisar de la copia de desarrollo antes de comparar versiones (fde5a8e)

  Después de un release, la copia de desarrollo ya trae la versión nueva en su
  package.json, así que nexa update desde ahí decía «tienes la más nueva»
  aunque la instalación publicada siguiera atrás.

## v0.4.0 — 2026-12-12

### Nuevo

- **history:** bitácora de cada intento de task run y nexa task history (416af61)

  Cada intento de task run agrega una línea a .nexa/historial.jsonl del repo
  principal: resultado, tiempos, tamaño del cambio, revisiones y criterios que
  fallaron. nexa task history resume intentos para entregar, lo que más falla
  y cuántas entregas no tocaron archivos de prueba.

### Arreglos

- **submit:** nombrar check-spec en el aviso del plano archivado (b8037a5)

## v0.3.0 — 2026-12-12

### Nuevo

- **setup:** preparar la mesa de trabajo con commands.setup (0ee50b5)

  La mesa es un git worktree y solo trae lo que está en git: sin
  dependencias ni .env, las pruebas fallaban por algo que no era culpa
  del coder. commands.setup corre al final de task open, antes del primer
  intento de task run si la mesa no está lista, y en task check cuando
  cambia la huella de los archivos de dependencias. nexa task setup lo
  corre a mano. $NEXA_REPO_ROOT apunta a la carpeta principal.

  nexa init ahora combina lo que encuentra (Laravel trae composer.json y
  package.json), propone setup, usa php artisan test en Laravel y
  reconoce Flutter.

## v0.2.0 — 2026-12-11

### Nuevo

- **update:** nexa update cambia la instalación a la última versión (b290cd8)

  Busca la etiqueta vX.Y.Z más nueva, muestra lo nuevo del CHANGELOG y
  cambia a esa versión con npm ci y build; si algo falla, regresa sola a
  la versión de antes. --check solo avisa. No toca una copia de
  desarrollo (en una rama o con cambios sin commit).

  Además, los errores de run() muestran la salida normal cuando la de
  errores viene vacía (tsc escribe ahí sus errores).

## v0.1.0 — 2026-12-11

### Nuevo

- **release:** npm run release calcula la versión y escribe el CHANGELOG (f6bb470)

  La versión nueva sale de los Conventional Commits desde la última
  etiqueta (feat → menor, fix/perf → parche, ! → mayor). Revisa antes de
  tocar nada, pregunta antes de crear y antes de subir, y sube commit y
  etiqueta juntos con git push --atomic.

- **task-run:** ciclo completo con IA, del coder al PR (0217197)

  - el coder programa en la mesa (sesión nueva por intento, llave full)
  - task check e inspector revisan; lo que falla vuelve como corrección
  - se detiene en seco si el coder modifica el plano
  - máximo 5 intentos; si se agotan, no hay PR y queda el último reporte
  - límite por intento configurable: limits.coder_minutes (15 por defecto)
  - task submit se divide en reviewWork y publishWork para reutilizarlas

- **task-submit:** publicar el commit revisado y abrir o actualizar el PR (e2c7e94)

  - sube exactamente el commit verificado, sin --force
  - título con Conventional Commits según los commits del task
  - cuerpo con Closes #N, plano, tabla del inspector y control de calidad
  - al volver a entregar actualiza el mismo PR (gh api; gh pr edit falla en gh 2.45)

- **task-submit:** el inspector revisa contra el plano y nexa calcula el veredicto (60cefc5)

  - prompts/reviewer.md: formulario JSON criterio por criterio, con evidencia
  - review/review.ts: valida el formulario y calcula PASA / NO_PASA
  - la revisión se anula si el inspector modifica archivos
  - todos los roles usan claude por defecto (el reviewer corre en sesión nueva)

- **task-check:** mostrar primero los renglones que explican el fallo (b21b55d)
- **task-check:** control de calidad sin IA dentro de la mesa de trabajo (2d16e68)
- nexa task open (issue, rama, mesa de trabajo y plano archivado) (f18c70e)
- nexa create-task (entrevista, dibujante, inspector y correcciones) (1a22bd0)
- prompts del planner y del spec_writer con huecos validados (c3f2062)
- niveles de permiso por rol (llaves write/full) (c361d40)
- formato del spec y nexa check-spec (2a71bed)
- capa de agentes (runAgent, nexa agents list/preview/test) (cb1ccec)
- configuración global y por proyecto (nexa init, nexa config) (e2ee6d9)

### Arreglos

- **task-run:** nombres de tests con número de task y mensajes al día (1052962)

  - el coder nombra las pruebas "#<n> CA-<m>: …": los criterios se numeran
    por task y se repetían entre tasks (lo detectó el inspector en el task #3)
  - task new y task open ya no dicen que el siguiente paso falta construirse

- **agents:** terminar al agente headless junto con todo lo que lanzó (9cbd10f)

  El agente corre en su propio grupo de procesos. Al acabarse el tiempo,
  al salir o con Ctrl+C, nexa termina al grupo entero para no dejar
  procesos huérfanos (tests, servidores de desarrollo...).

- **reviewer:** avisar que nexa ya corrió las pruebas (e70cf10)
- **task-open:** commit del plano con encabezado corto y título en el cuerpo (a6dcd0f)
- instrucciones más claras al iniciar la entrevista (186d61b)
- agents test avisa cuando no estás dentro de un repo git (e7db7f7)

### Mejoras

- **spec:** llamar check-spec por su nombre en vez de "inspector" (fdfed7e)

  "Inspector" es el reviewer de IA; check-spec es el revisor de formato
  del plano, sin IA. Usar la misma palabra para los dos confundía.

- create-task pasa a ser nexa task new (e50f9e1)
