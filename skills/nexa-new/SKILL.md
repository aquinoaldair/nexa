---
name: nexa-new
description: Convierte una idea en un plano (spec) de nexa, listo para abrir como task. Tú entrevistas al usuario en este chat con la guía de nexa, y nexa dibuja y revisa el plano. Úsala cuando el usuario pida crear, planear o armar un task nuevo con nexa, por ejemplo "/nexa-new agregar filtro por fecha" o "arma un task de nexa para esto".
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
   - nexa prepara el borrador e imprime la guía de la entrevista: cómo entrevistar, dónde guardar el resumen y qué correr después.
   - Si nexa dice que ya existe un borrador con ese nombre, pregúntale al usuario qué prefiere, y repite el comando con su opción:
     - rehacer el plano con la entrevista guardada: `--reuse-interview`, sin `--chat`;
     - empezar de cero: `--force`;
     - usar otro nombre: `--slug <nombre>`.
   - nexa necesita red (GitHub o GitLab) y su agente para dibujar el plano. Si tus comandos corren en un sandbox, corre nexa fuera, pidiendo el permiso si hace falta.
3. **Entrevista al usuario** siguiendo esa guía, aquí en el chat. Lo que ya se dijo en esta conversación cuenta: no lo vuelvas a preguntar, confírmalo.
4. **Sigue la guía hasta el final:**
   - guarda el resumen donde dice;
   - corre el comando que da para dibujar el plano;
   - cuéntale al usuario el resultado;
   - pregúntale si lo abre.

## Reglas

- Mientras dura la entrevista, no programes ni cambies archivos del proyecto: el único archivo que escribes es el resumen.
- No escribas tú el plano (`spec.md`): lo dibuja nexa.
- Abre el task (crea el issue) solo si el usuario dice que sí.
