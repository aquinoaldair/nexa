# Mostrar el marcador durante la transmisión

## Problema
Quien se conecta tarde a la transmisión en Facebook no sabe cómo va el partido.

## Qué debe hacer
- Mostrar los nombres de ambos equipos y sus goles en una esquina del video.
- El operador suma o resta un gol a cada equipo con un botón.

## Criterios de aceptación

### CA-1 — Sumar un gol al local
- Dado un partido 0-0
- Cuando el operador presiona "+1 local"
- Entonces el video muestra 1-0 en menos de 2 segundos

### CA-2 — Restar un gol al local
- Dado un marcador 1-0
- Cuando el operador presiona "-1 local"
- Entonces el video muestra 0-0 en menos de 2 segundos

### CA-3 — El marcador no baja de cero
- Dado un marcador 0-0
- Cuando el operador presiona "-1 local"
- Entonces el marcador sigue en 0-0 y el botón "-1 local" queda deshabilitado

## Fuera de alcance
- Tiempo del partido y tarjetas (se harán en otro task).
- Penales.

## Contexto del código
- Aún no hay código: es la primera pantalla del proyecto.

## Supuestos
- El operador controla la transmisión desde una sola computadora.
