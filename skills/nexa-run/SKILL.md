---
name: nexa-run
description: Corre un task de nexa de punta a punta. El coder programa, nexa revisa y corrige hasta 5 veces, y abre el PR. Úsala cuando el usuario pida correr o ejecutar un task de nexa por su número, por ejemplo "/nexa-run 12" o "corre el task 12 con nexa".
---
<!-- nexa:skill {{version}} · la instala `nexa skills install` y se reemplaza al actualizar nexa: no la edites aquí -->

# Correr un task de nexa

`nexa task run <número>` hace todo el ciclo:
- comprueba que ya esté unido lo que el task necesita, y trae lo último de la rama principal;
- el coder programa en el worktree del task;
- nexa corre el control de calidad, y el revisor compara el cambio contra la spec;
- si algo falla, corrige hasta 5 veces;
- si pasa, abre el PR (MR en GitLab).

## Pasos

1. **El número del task.** Es el número del issue, y viene en lo que pidió el usuario (`/nexa-run 12` → 12).
   - Si no lo dio, corre `git worktree list`: cada task abierto tiene una rama `task/<número>-<nombre>`.
   - Si hay un solo task abierto, usa ese. Si hay varios, pregunta cuál.
   - Un task que abrió alguien de producto todavía no tiene worktree: nexa lo crea al empezar, desde su rama.
2. **Córrelo** desde la carpeta del proyecto o desde el worktree del task:
   ```
   nexa task run <número>
   ```
   - nexa necesita red (GitHub o GitLab) y escribe fuera de esta carpeta: el worktree del task vive al lado del proyecto. Si tus comandos corren en un sandbox, corre este fuera, pidiendo el permiso si hace falta. Dentro del sandbox falla con errores como `Falló: git rev-parse`.
   - Puede tardar: son hasta 5 intentos del coder, más las pruebas y la revisión de cada uno. El límite de minutos por intento lo imprime nexa al empezar.
   - Córrelo en segundo plano si puedes (en Claude Code, Bash con `run_in_background`) y espera el aviso de que terminó.
   - Nunca lo corras con un límite de tiempo corto: cortarlo deja el intento a medias.
   - No lo lances dos veces. Si nexa dice que el task ya se está ejecutando, no es un error que arreglar: díselo al usuario y no insistas.
3. **Mientras corre:**
   - No toques el worktree del task (`<proyecto>-tasks/<número>-…`): ahí trabaja el coder.
   - Dile al usuario que quedó corriendo y que le avisas al terminar.
4. **Al terminar**, lee el final de la salida y cuéntale al usuario en pocas líneas qué pasó:
   - **`✓ ENTREGADO en N intentos · <link>`:** dale el link del PR y cuántos intentos usó. Cuéntale también las notas que siguen (si se actualizó un PR que ya existía, qué no se comprobó, si faltan capturas, qué le toca revisar): no digas que todo pasó si algo no se comprobó. El usuario lo revisa y lo une. Ahí terminas: no esperes el pipeline.
   - **`✗ Se agotaron los 5 intentos`:** dile qué falló al final y lo que nexa propone. Lo que falló está en `.nexa/run/ultimo-reporte.md`, dentro del worktree.
   - **`necesita algo que todavía no está en main` (⛔):** nexa no empezó, porque el task depende de otro PR. Dile cuál es, con su link, y qué falta (unirlo, o correr antes ese otro task). No esperes, no lo repitas solo, no unas ese PR, no corras el otro task sin que te lo pida, ni quites la dependencia.
   - **Cambios sin commit en el worktree, o una rama que no es la del task:** nexa no empezó. Dile qué archivos o qué rama son y deja que él decida: no hagas commit, no los muevas, no los descartes ni cambies de rama por tu cuenta.
   - **El código está revisado y subido, pero no se pudo abrir el PR:** no vuelvas a correr el task. Dale el comando `nexa task submit` que imprime nexa.
   - **El PR del task ya se unió o se cerró:** nexa no empezó. Si quiere otro cambio, es un task nuevo (`/nexa-new`).
   - **Un error antes de empezar** (no encuentra el worktree, falló setup…): dale el mensaje de nexa tal cual, con la solución que trae.

## Reglas

- Nunca unas (merge) ni apruebes el PR: eso lo decide el usuario.
- Tu trabajo termina cuando nexa termina. No esperes, vigiles ni consultes el pipeline (CI/CD) del PR, ni dejes comandos en segundo plano para eso. El resultado del pipeline lo ve el usuario en el PR.
- No arregles tú el código ni la spec del task. Si falló, explícale al usuario lo que nexa propone y deja que él decida. Las opciones son:
  - cambiar la spec con `nexa task edit <número>`;
  - corregir a mano y entregar con `nexa task submit` dentro del worktree.
- Para ver cómo han ido las corridas: `nexa task history`.
