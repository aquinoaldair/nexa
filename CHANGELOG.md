# Cambios en nexa

Cada versión, de la más nueva a la más vieja. Lo genera `npm run release` a partir de los commits.

## v0.7.1 — 2026-12-13

### Arreglos

- **spec:** criterios sobre qué debe pasar y pruebas que ejecutan el código (d30d6b6)

## v0.7.0 — 2026-12-13

### Nuevo

- **spec:** criterios que se comprueban sin una persona y revisión manual en el PR (5f6b22c)

## v0.6.0 — 2026-12-12

### Nuevo

- **init:** detectar si las pruebas corren en Docker y comprobar el comando (b5dbfa2)

## v0.5.0 — 2026-12-12

### Nuevo

- **init:** recetas por stack que reconocen el proyecto y avisan lo que falta (73fcaa0)

### Arreglos

- **check:** quitar los colores de la terminal de la salida de los comandos (a1b2180)
- **update:** avisar de la copia de desarrollo antes de comparar versiones (fde5a8e)

## v0.4.0 — 2026-12-12

### Nuevo

- **history:** bitácora de cada intento de task run y nexa task history (416af61)

### Arreglos

- **submit:** nombrar check-spec en el aviso del plano archivado (b8037a5)

## v0.3.0 — 2026-12-12

### Nuevo

- **setup:** preparar la mesa de trabajo con commands.setup (0ee50b5)

## v0.2.0 — 2026-12-11

### Nuevo

- **update:** nexa update cambia la instalación a la última versión (b290cd8)

## v0.1.0 — 2026-12-11

### Nuevo

- **release:** npm run release calcula la versión y escribe el CHANGELOG (f6bb470)
- **task-run:** ciclo completo con IA, del coder al PR (0217197)
- **task-submit:** publicar el commit revisado y abrir o actualizar el PR (e2c7e94)
- **task-submit:** el inspector revisa contra el plano y nexa calcula el veredicto (60cefc5)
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
- **agents:** terminar al agente headless junto con todo lo que lanzó (9cbd10f)
- **reviewer:** avisar que nexa ya corrió las pruebas (e70cf10)
- **task-open:** commit del plano con encabezado corto y título en el cuerpo (a6dcd0f)
- instrucciones más claras al iniciar la entrevista (186d61b)
- agents test avisa cuando no estás dentro de un repo git (e7db7f7)

### Mejoras

- **spec:** llamar check-spec por su nombre en vez de "inspector" (fdfed7e)
- create-task pasa a ser nexa task new (e50f9e1)
