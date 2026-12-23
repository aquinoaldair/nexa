// Lo que cambia en las reglas cuando el proyecto tiene pruebas de navegador (commands.e2e en .nexa.yml).
//
// Sin ellas, nadie en nexa "ve" la página: lo visual se le deja a la persona como revisión manual.
// Con ellas, lo que una persona vería o haría en la página (que aparezca un texto, que un botón
// abra un menú) también lo comprueba una prueba, y la revisión manual queda para los gustos.
// Los textos viven aquí, juntos, para que el entrevistador, el redactor, el coder y check-spec
// digan lo mismo.

// El ejemplo que se repite en todos los textos: lo que cuenta como "se ve o se hace en la página".
const OBSERVABLE =
  "que aparezca un texto, que un botón abra un menú, que un enlace lleve a otra página, cómo se acomoda en el celular, " +
  "que no haya errores en la consola";

const WHAT_IT_DOES = "abren la app en un navegador real, hacen clic y comprueban lo que aparece en la página";

// Cuándo hace falta una revisión manual: solo si el cambio toca cómo se ve algo. Poner un dato dentro de
// algo que ya existe y ya se ve bien (una X en una casilla que ya está) lo comprueba una prueba: que una
// persona lo mire no agrega nada, y le quita autonomía al ciclo.
export const ONLY_NEW_LOOK =
  "Solo hace falta cuando el cambio crea o modifica cómo se ve algo (un diseño, un estilo, una posición nueva). " +
  "Si solo cambia qué datos aparecen dentro de algo que ya existe y ya se ve bien (por ejemplo, una X en una casilla " +
  "que ya está en el documento, o un texto en un campo que ya está en la pantalla), no hay revisión manual: basta con " +
  "que una prueba compruebe el dato.";

// Los tamaños de una captura cuando la spec no dice otro.
export const CAPTURE_SIZES = "en computadora (1280×800) y en celular (375×667)";

// Cuándo lleva capturas el PR: la misma regla que la revisión manual, pero aquí no le quita nada a nadie.
const CAPTURES_WHEN =
  "solo cuando el cambio crea o modifica cómo se ve algo (un diseño, un estilo, una pantalla nueva). Si el cambio " +
  "no se ve (lógica, datos, configuración), no va.";

// Para el entrevistador (planner y planner-edit), dentro de "Cómo sabremos que funciona".
export function plannerBrowserRule(e2e?: string): string {
  if (!e2e) {
    return (
      "Si algo solo se puede comprobar viéndolo (cómo se ve en el navegador o en un PDF, una animación), anótalo aparte como " +
      "**revisión manual**: la hará la persona al revisar el PR, porque ni las pruebas ni el revisor abren un navegador. " +
      ONLY_NEW_LOOK
    );
  }
  return (
    `Este proyecto tiene **pruebas de navegador** (\`${e2e}\`): ${WHAT_IT_DOES}. Así que lo que una persona ` +
    `vería o haría en la página (${OBSERVABLE}) también lo comprueba una prueba: anótalo como un resultado ` +
    "esperado más, no como revisión manual. Solo un juicio de gusto que nadie puede medir (si un color o un tamaño " +
    "se ve bien) va aparte como **revisión manual**, y casi nunca hace falta. " +
    ONLY_NEW_LOOK
  );
}

// Para el redactor (spec-writer): una o dos viñetas de sus reglas.
export function specWriterBrowserRules(e2e?: string): string {
  if (!e2e) {
    return [
      "- Ni las pruebas ni el revisor abren un navegador ni usan la app a mano.",
      "- Si en el resumen hay una verificación que solo una persona puede hacer (abrir la página en el navegador, revisar " +
        "la consola, ver una animación), busca el comportamiento que una prueba sí puede comprobar (por ejemplo: " +
        '"`GET /inertia` responde con el componente `InertiaPrueba` y la prop `mensaje`") y escríbelo como criterio; ' +
        'la verificación visual va en "## Revisión manual", para que la persona la haga al revisar el PR.',
      `- "## Revisión manual": ${ONLY_NEW_LOOK} Si el resumen trae una así, no la pongas y dilo en una línea en "Supuestos".`,
    ].join("\n");
  }
  return [
    `- Este proyecto tiene pruebas de navegador (\`${e2e}\`): ${WHAT_IT_DOES}. Lo que una persona vería o haría ` +
      `en la página (${OBSERVABLE}) es un **criterio**, que se comprueba con una prueba de navegador. Escríbelo ` +
      'como lo viviría una persona, por ejemplo: "Dado que entro a `/dashboard` desde un celular, Cuando toco el ' +
      'botón del menú, Entonces aparece el enlace Inicio". Si el resumen lo puso como revisión manual, pásalo a criterio. ' +
      "Si algo pasa igual en escritorio y en celular, es un solo criterio.",
    '- "## Revisión manual" es solo para un juicio de gusto que ninguna prueba puede medir (si un color o un tamaño ' +
      `se ve bien). Casi siempre se omite. ${ONLY_NEW_LOOK} Si el resumen trae una así, no la pongas y dilo en una línea en "Supuestos".`,
    `- "## Capturas": ${CAPTURES_WHEN} Pon una viñeta por pantalla que quien revise el PR debe ver, con su ` +
      "dirección y, si hace falta, cómo llegar a lo que se muestra. El coder las toma con las pruebas de navegador " +
      "y nexa las pone en el PR. No son criterios, y nadie las tiene que pedir: si el cambio se ve, van.",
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

// Para la descripción del formato de la spec (format.ts).
export function formatManualBullet(manualSection: string, e2e?: string): string {
  if (!e2e) {
    return (
      `- Opcional: "${manualSection}", una viñeta por cada cosa que solo una persona puede comprobar (cómo se ve\n` +
      "  en el navegador o en un PDF, la consola del navegador, una animación). No son criterios: van al PR como\n" +
      "  pendientes para la persona. Úsala solo para eso; si algo se puede comprobar con una prueba, es un criterio.\n" +
      "  Y solo cuando el cambio crea o modifica cómo se ve algo: si solo cambia qué datos aparecen en algo que ya\n" +
      "  se ve bien, no va."
    );
  }
  return (
    `- Opcional: "${manualSection}", solo para un juicio de gusto que ninguna prueba puede medir (si un color o un\n` +
    "  tamaño se ve bien). No son criterios: van al PR como pendientes para la persona. Lo que se ve o se hace en la\n" +
    "  página es un criterio: este proyecto tiene pruebas de navegador. Y solo cuando el cambio crea o modifica cómo\n" +
    "  se ve algo: si solo cambia qué datos aparecen en algo que ya se ve bien, no va."
  );
}

// La viñeta de "Capturas" en la descripción del formato: solo con pruebas de navegador, que son las que las toman.
export function formatCapturesBullet(capturesSection: string, e2e?: string): string {
  if (!e2e) return "";
  return (
    `\n- Opcional: "${capturesSection}", ${CAPTURES_WHEN.replace(/\. /, ".\n  ")} Una viñeta por pantalla que debe verse\n` +
    "  en el PR, con su dirección y, si hace falta, cómo llegar a lo que se muestra. Por ejemplo:\n" +
    '  "- Página principal (`/`)" o "- Menú abierto en `/dashboard`, solo en celular". Si no dice tamaño, se toma\n' +
    `  ${CAPTURE_SIZES}. No son criterios: el coder las toma y nexa las pone en el PR.`
  );
}

export function formatHowToCheck(e2e?: string): string {
  if (!e2e) {
    return (
      "Cada criterio describe QUÉ debe pasar (un comportamiento), no cómo está escrito el código, y se tiene que\n" +
      "poder comprobar SIN una persona: de preferencia con una prueba que ejecute el código, o con un comando del\n" +
      "proyecto (build, lint, test). Ni las pruebas ni el revisor abren un navegador, miran la pantalla ni usan la\n" +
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

// Para el coder, cuando la spec pide capturas: cómo tomarlas y dónde dejarlas. `dir` es la carpeta completa
// (.nexa/capturas/ del worktree), que nexa ya creó y vació. Sin pruebas de navegador no hay con qué tomarlas.
export function coderCapturesRule(requested: boolean, e2e: string | undefined, dir: string): { rule: string; exception: string } {
  if (!requested || !e2e) return { rule: "", exception: "" };
  return {
    rule:
      '   - **Capturas para el PR.** La spec tiene una sección "Capturas": quien revise el PR quiere ver cómo quedó. ' +
      `Después de tu último commit, tómalas con las pruebas de navegador del proyecto (\`${e2e}\`), con la app y los ` +
      "datos de prueba que ya usan, nunca con datos reales:\n" +
      `     - Una imagen PNG por pantalla y por tamaño. Si la viñeta no dice tamaño, tómala ${CAPTURE_SIZES}, con la página completa.\n` +
      `     - Guárdalas en esta carpeta, con su ruta completa: \`${dir}\`. Ya existe y no está en git. Si las pruebas ` +
      "corren en un contenedor, revisa que esa ruta se vea dentro (casi siempre montan la carpeta del proyecto).\n" +
      "     - Escribe ahí mismo `capturas.json`: la lista en el orden en que deben verse, con un título corto para cada una. " +
      'Por ejemplo: `[{"archivo": "inicio-computadora.png", "titulo": "Página principal · computadora (1280×800)"}]`.\n' +
      "     - El script con el que las tomes no va en ningún commit: bórralo al terminar y deja `git status` limpio.\n",
    exception: ", salvo la carpeta de las capturas",
  };
}
