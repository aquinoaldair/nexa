// Flutter y Dart.

import type { Recipe } from "./types.js";

export const flutter: Recipe = {
  id: "flutter",
  detect(project) {
    if (!project.has("pubspec.yaml")) return null;
    const isFlutter = /^\s*flutter:/m.test(project.text("pubspec.yaml"));
    const tool = isFlutter ? "flutter" : "dart";
    return {
      label: isFlutter ? "Flutter" : "Dart",
      setup: [`${tool} pub get`],
      tools: [tool],
      lint: `${tool} analyze`,
      // `flutter test` sin carpeta test/ falla: solo se propone si hay pruebas.
      test: project.has("test") ? `${tool} test` : undefined,
      testsLookedFor: "una carpeta test/",
      suggest: project.has("test")
        ? undefined
        : [
            {
              check: "test",
              what: "Pruebas",
              task: isFlutter
                ? "Agrega pruebas con flutter_test en la carpeta test/: de widgets para las pantallas principales " +
                  "(lo que se ve y lo que pasa al tocar) y unitarias para la lógica."
                : "Agrega pruebas con package:test en la carpeta test/: la lógica principal, con sus casos normales y de error.",
              command: `${tool} test`,
            },
          ],
    };
  },
  installer: { files: ["pubspec.yaml", "pubspec.lock"], command: () => "flutter pub get" },
};
