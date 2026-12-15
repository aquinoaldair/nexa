// Lo que cambia en las reglas cuando el proyecto tiene pruebas de navegador (commands.e2e en .nexa.yml).
//
// Sin ellas, nadie en nexa "ve" la página: lo visual se le deja a la persona como revisión manual.
// Con ellas, lo que una persona vería o haría en la página (que aparezca un texto, que un botón
// abra un menú) también lo comprueba una prueba, y la revisión manual queda para los gustos.
// Los textos viven aquí, juntos, para que el entrevistador, el dibujante, el coder y check-spec
// digan lo mismo.

// El ejemplo que se repite en todos los textos: lo que cuenta como "se ve o se hace en la página".
const OBSERVABLE =
  "que aparezca un texto, que un botón abra un menú, que un enlace lleve a otra página, cómo se acomoda en el celular, " +
  "que no haya errores en la consola";

const WHAT_IT_DOES = "abren la app en un navegador real, hacen clic y comprueban lo que aparece en la página";

// Para el entrevistador (planner y planner-edit), dentro de "Cómo sabremos que funciona".
export function plannerBrowserRule(e2e?: string): string {
  if (!e2e) {
    return (
      "Si algo solo se puede comprobar viéndolo (cómo se ve en el navegador, una animación), anótalo aparte como " +
      "**revisión manual**: la hará la persona al revisar el PR, porque ni las pruebas ni el inspector abren un navegador."
    );
  }
  return (
    `Este proyecto tiene **pruebas de navegador** (\`${e2e}\`): ${WHAT_IT_DOES}. Así que lo que una persona ` +
    `vería o haría en la página (${OBSERVABLE}) también lo comprueba una prueba: anótalo como un resultado ` +
    "esperado más, no como revisión manual. Solo un juicio de gusto que nadie puede medir (si un color o un tamaño " +
    'se ve bien) va aparte como **revisión manual**, y casi nunca hace falta.'
  );
}

// Para el dibujante (spec-writer): una o dos viñetas de sus reglas.
export function specWriterBrowserRules(e2e?: string): string {
  if (!e2e) {
    return [
      "- Ni las pruebas ni el inspector abren un navegador ni usan la app a mano.",
      "- Si en el resumen hay una verificación que solo una persona puede hacer (abrir la página en el navegador, revisar " +
        "la consola, ver una animación), busca el comportamiento que una prueba sí puede comprobar (por ejemplo: " +
        '"`GET /inertia` responde con el componente `InertiaPrueba` y la prop `mensaje`") y escríbelo como criterio; ' +
        'la verificación visual va en "## Revisión manual", para que la persona la haga al revisar el PR.',
    ].join("\n");
  }
  return [
    `- Este proyecto tiene pruebas de navegador (\`${e2e}\`): ${WHAT_IT_DOES}. Lo que una persona vería o haría ` +
      `en la página (${OBSERVABLE}) es un **criterio**, que se comprueba con una prueba de navegador. Escríbelo ` +
      'como lo viviría una persona, por ejemplo: "Dado que entro a `/dashboard` desde un celular, Cuando toco el ' +
      'botón del menú, Entonces aparece el enlace Inicio". Si el resumen lo puso como revisión manual, pásalo a criterio. ' +
      "Si algo pasa igual en escritorio y en celular, es un solo criterio.",
    '- "## Revisión manual" es solo para un juicio de gusto que ninguna prueba puede medir (si un color o un tamaño ' +
      "se ve bien). Casi siempre se omite.",
  ].join("\n");
}

// Para el coder: una sub-viñeta del paso de las pruebas, o nada si no hay pruebas de navegador.
export function coderBrowserRule(e2e?: string): string {
  if (!e2e) return "";
  return (
    `   - Los criterios sobre lo que se ve o se hace en la página se comprueban con **pruebas de navegador** ` +
    `(\`${e2e}\`), en la carpeta donde el proyecto ya tiene las suyas y siguiendo su estilo. Prueba lo que haría ` +
    "una persona (entrar, hacer clic, ver qué aparece), usando textos, roles y etiquetas visibles en vez de clases de CSS.\n"
  );
}

// Para la descripción del formato del plano (format.ts).
export function formatManualBullet(manualSection: string, e2e?: string): string {
  if (!e2e) {
    return (
      `- Opcional: "${manualSection}", una viñeta por cada cosa que solo una persona puede comprobar (cómo se ve\n` +
      "  en el navegador, la consola del navegador, una animación). No son criterios: van al PR como pendientes\n" +
      "  para la persona. Úsala solo para eso; si algo se puede comprobar con una prueba, es un criterio."
    );
  }
  return (
    `- Opcional: "${manualSection}", solo para un juicio de gusto que ninguna prueba puede medir (si un color o un\n` +
    "  tamaño se ve bien). No son criterios: van al PR como pendientes para la persona. Lo que se ve o se hace en la\n" +
    "  página es un criterio: este proyecto tiene pruebas de navegador."
  );
}

export function formatHowToCheck(e2e?: string): string {
  if (!e2e) {
    return (
      "Cada criterio describe QUÉ debe pasar (un comportamiento), no cómo está escrito el código, y se tiene que\n" +
      "poder comprobar SIN una persona: de preferencia con una prueba que ejecute el código, o con un comando del\n" +
      "proyecto (build, lint, test). Ni las pruebas ni el inspector abren un navegador, miran la pantalla ni usan la\n" +
      "app a mano: check-spec rechaza criterios que dependan de eso."
    );
  }
  return (
    "Cada criterio describe QUÉ debe pasar (un comportamiento), no cómo está escrito el código, y se tiene que\n" +
    "poder comprobar SIN una persona: con una prueba que ejecute el código (incluidas las pruebas de navegador del\n" +
    `proyecto, \`${e2e}\`, que ${WHAT_IT_DOES}) o con un comando del proyecto. Nadie usa la app a mano ni\n` +
    "juzga a simple vista: check-spec rechaza criterios que dependan de eso."
  );
}

// Una viñeta de revisión manual que una prueba de navegador sí podría comprobar: algo aparece, se muestra,
// está escondido o marcado, se abre, lleva a otro lado, se hace clic, qué dice el título o si hay errores.
// Un gusto ("el amarillo combina con el fondo", "la transición es suave") no entra.
const AUTOMATABLE = new RegExp(
  "\\b(" +
    [
      "aparecen?", "muestran?", "mostrando", "visibles?", "escondid[oa]s?", "ocult[oa]s?", "marcad[oa]s?",
      "abren?", "cierran?", "llevan? a", "redirige", "navega", "clic", "toca[rn]?", "pulsa[rn]?",
      "dice", "títulos?", "pestaña", "consola", "errore?s?",
    ].join("|") +
    ")\\b",
  "i",
);

export function looksAutomatable(item: string): boolean {
  return AUTOMATABLE.test(item);
}
