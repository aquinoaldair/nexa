---
name: nexa-new
description: Convierte una idea en un task de nexa. Tú entrevistas al usuario en este chat con la guía de nexa; nexa escribe y revisa la spec y abre el task (el issue en GitHub o GitLab). Úsala cuando el usuario pida crear, planear o armar un task nuevo con nexa, por ejemplo "/nexa-new agregar filtro por fecha" o "arma un task de nexa para esto".
---
<!-- nexa:skill {{version}} · la instala `nexa skills install` y se reemplaza al actualizar nexa: no la edites aquí -->

# Un task nuevo de nexa, desde el chat

En la terminal, `nexa task new` abre una sesión aparte para la entrevista. Aquí la haces tú, en este chat, y así aprovechas todo lo que ya platicaron.

## Pasos

1. **La idea.** Viene en lo que pidió el usuario (`/nexa-new agregar filtro por fecha`).
   - Si no la dio, pero en esta conversación ya se habló de algo, propón la idea en una frase y confírmala.
   - Si no hay nada, pregúntala.
2. **Pide la guía a nexa**, desde la carpeta del proyecto:
   ```
   nexa task new "<idea>" --chat
   ```
   - Si el usuario quiere solo la spec o leerla antes de publicar ("solo el borrador", "quiero revisarla antes", "no lo subas todavía"), agrega `--no-open`: nexa la escribe y no publica nada.
   - nexa prepara el borrador e imprime la guía de la entrevista: cómo entrevistar, dónde guardar el resumen y qué correr después.
   - Si nexa dice que ya existe un borrador con ese nombre, pregúntale al usuario qué prefiere, y repite el comando con su opción:
     - continuar la entrevista donde se quedó: `--chat --continue`, con el mismo `--slug`;
     - rehacer la spec con la entrevista guardada: `--reuse-interview`, sin `--chat`;
     - empezar de cero: `--force` (borra el borrador: dilo antes de usarlo);
     - usar otro nombre: `--slug <nombre>`.
   - nexa necesita red (GitHub o GitLab), su agente para escribir la spec y permiso para escribir fuera de esta carpeta (el worktree del task vive al lado del proyecto). Si tus comandos corren en un sandbox, corre nexa fuera, pidiendo el permiso si hace falta.
3. **Entrevista al usuario** siguiendo esa guía, aquí en el chat. Lo que ya se dijo en esta conversación cuenta: no lo vuelvas a preguntar, confírmalo.
4. **Sigue la guía hasta el final:**
   - guarda el resumen donde dice;
   - corre el comando que da, tal cual: escribe la spec y, si queda aprobada, abre el task (con `--no-open`, solo deja el borrador);
   - otra IA compara la spec con la entrevista. Si nexa dice que no recoge todo lo acordado, no publicó nada: muéstrale al usuario las diferencias y las opciones que da nexa, y deja que él decida;
   - cuéntale al usuario el resultado: la spec y el número del task.

## Reglas

- Mientras dura la entrevista, no programes ni cambies archivos del proyecto: el único archivo que escribes es el resumen.
- No escribas tú la spec (`spec.md`): la escribe nexa.
- Al pedir esta skill, el usuario ya pidió el task: nexa crea el issue en cuanto la spec queda aprobada, sin preguntar. La excepción es cuando pidió solo el borrador: entonces no lo abras hasta que lo pida (`nexa task open <nombre>`). Si cambia de opinión a media entrevista, agrega `--no-open` al comando final.
- Si nexa abrió el task pero falló el setup, el task ya existe: no repitas `task new`. Dile qué falló y que, al arreglarlo, corra `nexa task setup` dentro del worktree.
- Si quiere cambiar algo después, se hace con `nexa task edit <número>`.
