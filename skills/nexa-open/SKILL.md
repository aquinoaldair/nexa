---
name: nexa-open
description: Hace oficial un plano aprobado de nexa. Crea el issue en GitHub o GitLab, la rama y la mesa de trabajo del task. Úsala cuando el usuario pida abrir un task o un borrador de nexa, por ejemplo "/nexa-open filtro-por-fecha" o "abre el task del filtro".
---
<!-- nexa:skill {{version}} · la instala `nexa skills install` y se reemplaza al actualizar nexa: no la edites aquí -->

# Abrir un task de nexa

`nexa task open <nombre>` toma un plano aprobado (un borrador de `nexa task new`) y lo hace oficial. Crea:
- el issue;
- la rama `task/<número>-<nombre>`;
- la mesa de trabajo, al lado del proyecto, con sus dependencias instaladas.

## Pasos

1. **El nombre del borrador.** Viene en lo que pidió el usuario.
   - Si no lo dio, o no coincide exacto, mira los borradores: son las carpetas dentro de `.nexa/drafts/`, en la carpeta principal del proyecto.
   - Si hay un solo borrador, usa ese. Si hay varios, dile sus nombres y pregunta cuál.
2. **Ábrelo** desde la carpeta del proyecto:
   ```
   nexa task open <nombre>
   ```
   - nexa necesita red (GitHub o GitLab) y escribe fuera de esta carpeta: la mesa del task vive al lado del proyecto. Si tus comandos corren en un sandbox, corre este fuera, pidiendo el permiso si hace falta. Dentro del sandbox falla con errores como `Falló: git rev-parse`.
   - Crea el issue en el repo del proyecto. El usuario ya lo pidió al invocar esta skill.
   - Si instala dependencias (setup), puede tardar unos minutos: dale tiempo de sobra, o córrelo en segundo plano.
3. **Cuéntale** al usuario el resultado en pocas líneas: el número y el link del issue, y dónde quedó la mesa.
   - El siguiente paso es `/nexa-run <número>` (o `nexa task run <número>`).
   - **Si setup falló:** el task ya quedó abierto. Dile qué falló, y que cuando esté arreglado se corre `nexa task setup` dentro de la mesa.
   - **Si nexa se niega** (por ejemplo, el plano no pasa la revisión de formato): dale el mensaje tal cual, con la solución que trae.

## Reglas

- No abras borradores que el usuario no pidió.
- No cambies el plano (`spec.md`) para que pase. El plano se cambia con `nexa task new` o con `nexa task edit`.
