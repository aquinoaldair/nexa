---
name: nexa-check
description: Revisa un task de nexa sin IA. Comprueba el worktree, los commits, los conflictos con la rama base, el build, el lint y las pruebas. Úsala cuando el usuario pida revisar o comprobar un task de nexa, por ejemplo "/nexa-check 12" o "¿pasa el task 12?".
---
<!-- nexa:skill {{version}} · la instala `nexa skills install` y se reemplaza al actualizar nexa: no la edites aquí -->

# Revisar un task de nexa

`nexa task check` corre el mismo control de calidad que nexa corre antes de entregar, y no usa IA. Revisa:
- que el worktree no tenga cambios sin commit;
- que haya trabajo además de la spec;
- que los commits sigan Conventional Commits;
- que se pueda unir a la rama base sin conflictos;
- que pasen los comandos `build`, `lint`, `test` y `e2e` de `.nexa.yml`.

## Pasos

1. **El número del task.** Viene en lo que pidió el usuario (`/nexa-check 12` → 12).
   - Si no lo dio y estás dentro del worktree de un task (rama `task/<número>-…`), revisa ese task.
   - Si no, corre `git worktree list` y pregunta cuál.
2. **Córrelo** desde la carpeta del proyecto o desde cualquier worktree:
   ```
   nexa task check <número> --json
   ```
   - nexa necesita red (GitHub o GitLab) y escribe fuera de esta carpeta: el worktree del task vive al lado del proyecto. Si tus comandos corren en un sandbox, corre este fuera, pidiendo el permiso si hace falta. Dentro del sandbox falla con errores como `Falló: git rev-parse`.
   - Las pruebas pueden tardar varios minutos: dale tiempo de sobra.
   - Si falla, sale con código 1, pero el JSON igual se imprime.
3. **Lee el JSON:**
   - `ok` dice si el task pasa.
   - `checks` trae cada revisión, con `name`, `ok`, `detail` y `skipped` (`skipped` es una revisión que no aplica o no está configurada).
4. **Cuéntale** al usuario en pocas líneas:
   - si pasa (VERIFICADO) o no;
   - el detalle de cada revisión que falló;
   - las saltadas, solo si importan (por ejemplo, que no hay pruebas configuradas).

## Reglas

- Solo revisa. No corrijas el código ni hagas commits en el worktree, a menos que el usuario lo pida.
- Si algo falla por el entorno y no por el código del task, dilo así. Ejemplos: Docker apagado, o falta la imagen del proyecto.
