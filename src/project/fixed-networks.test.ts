import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { copiedNetworks, findNetworkFixes, rewriteShell, targetsOf } from "./fixed-networks.js";
import type { ComposeConfig } from "./docker-tests.js";

const NET = ["tienda_default"];
const one = (line: string) => rewriteShell(line, NET);

describe("rewriteShell", () => {
  it("cambia una asignación sin comillas por la variable, con la red de siempre como respaldo", () => {
    expect(one("RED=tienda_default").text).toBe('RED="${NEXA_DOCKER_NETWORK:-tienda_default}"');
  });

  it("cambia --network con espacio o con =", () => {
    expect(one("docker run --network tienda_default -h x img").text).toBe(
      'docker run --network "${NEXA_DOCKER_NETWORK:-tienda_default}" -h x img',
    );
    expect(one("docker run --network=tienda_default img").text).toBe('docker run --network="${NEXA_DOCKER_NETWORK:-tienda_default}" img');
  });

  it("dentro de comillas dobles solo cambia el nombre", () => {
    expect(one('RED="tienda_default"').text).toBe('RED="${NEXA_DOCKER_NETWORK:-tienda_default}"');
  });

  it("entre comillas simples solas las cambia por dobles, para que la variable se expanda", () => {
    expect(one("RED='tienda_default'").text).toBe('RED="${NEXA_DOCKER_NETWORK:-tienda_default}"');
  });

  it("no toca comillas simples con más texto (sh -c '…'): queda para cambiar a mano", () => {
    const r = one("sh -c 'docker run --network tienda_default img'");
    expect(r.text).toBe("sh -c 'docker run --network tienda_default img'");
    expect(r.manual).toEqual(["sh -c 'docker run --network tienda_default img'"]);
  });

  it("no toca comentarios, nombres más largos ni lo ya cambiado", () => {
    const text = [
      "# usa la red tienda_default",
      "docker ps # tienda_default",
      "OTRA=tienda_default_2",
      'RED="${NEXA_DOCKER_NETWORK:-tienda_default}"',
      "echo $# tienda_default",
    ].join("\n");
    const r = rewriteShell(text, NET);
    expect(r.changes).toEqual([{ before: "echo $# tienda_default", after: 'echo $# "${NEXA_DOCKER_NETWORK:-tienda_default}"' }]);
    expect(r.text.split("\n").slice(0, 4)).toEqual(text.split("\n").slice(0, 4));
  });

  it("dice qué líneas cambian, sin la sangría", () => {
    expect(one("  RED=tienda_default").changes).toEqual([{ before: "RED=tienda_default", after: 'RED="${NEXA_DOCKER_NETWORK:-tienda_default}"' }]);
  });
});

describe("copiedNetworks", () => {
  it("da el nombre real de las redes donde viven los servicios copiados", () => {
    const compose: ComposeConfig = {
      name: "tienda",
      services: { app: { networks: { front: null } }, db: { networks: { default: null, back: null } } },
      networks: { default: { name: "tienda_default" }, back: { name: "otra_red" }, front: { name: "tienda_front" } },
    };
    expect(copiedNetworks(compose, ["db"])).toEqual(["tienda_default", "otra_red"]);
  });
});

describe("findNetworkFixes", () => {
  let root: string;
  const setup = (files: Record<string, string>) => {
    root = mkdtempSync(join(tmpdir(), "nexa-net-"));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(root, name, ".."), { recursive: true });
      writeFileSync(join(root, name), text);
    }
  };
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("sigue npm run hasta el .sh y lo cambia (como unas pruebas de navegador)", () => {
    setup({
      "package.json": JSON.stringify({ scripts: { e2e: "sh scripts/e2e.sh", test: "vitest run" } }, null, 4),
      "scripts/e2e.sh": "#!/bin/sh\nset -eu\nRED=tienda_default\ndocker run --network \"$RED\" img\n",
    });
    const fixes = findNetworkFixes(root, ["npm run build", "npm test", "npm run e2e"], NET);
    expect(fixes).toEqual([
      {
        file: "scripts/e2e.sh",
        changes: [{ before: "RED=tienda_default", after: 'RED="${NEXA_DOCKER_NETWORK:-tienda_default}"' }],
        manual: [],
        text: '#!/bin/sh\nset -eu\nRED="${NEXA_DOCKER_NETWORK:-tienda_default}"\ndocker run --network "$RED" img\n',
      },
    ]);
  });

  it("cambia un script de package.json sin reformatear el archivo", () => {
    const pkg = '{\n    "scripts": {\n        "e2e": "docker run --network tienda_default img"\n    }\n}\n';
    setup({ "package.json": pkg });
    const [fix] = findNetworkFixes(root, ["pnpm e2e"], NET);
    expect(fix.file).toBe("package.json");
    expect(fix.text).toBe('{\n    "scripts": {\n        "e2e": "docker run --network \\"${NEXA_DOCKER_NETWORK:-tienda_default}\\" img"\n    }\n}\n');
    expect(JSON.parse(fix.text!).scripts.e2e).toBe('docker run --network "${NEXA_DOCKER_NETWORK:-tienda_default}" img');
  });

  it("un Makefile solo se muestra: ahí $ se escribe $$", () => {
    setup({ Makefile: "e2e:\n\tdocker run --network tienda_default img\n" });
    expect(findNetworkFixes(root, ["make e2e"], NET)).toEqual([
      { file: "Makefile", changes: [], manual: ["docker run --network tienda_default img"] },
    ]);
  });

  it("no encuentra nada si los scripts no usan esas redes, o si no hay redes que copiar", () => {
    setup({ "package.json": JSON.stringify({ scripts: { e2e: "playwright test" } }), "x.sh": "RED=tienda_default\n" });
    expect(findNetworkFixes(root, ["npm run e2e"], NET)).toEqual([]);
    expect(findNetworkFixes(root, ["sh x.sh"], [])).toEqual([]);
  });

  it("solo sigue archivos del proyecto que existen", () => {
    setup({ "a.sh": "x" });
    expect(targetsOf(root, ["sh a.sh && sh ../fuera.sh && ./falta.sh && npm ci"])).toEqual([{ kind: "sh", file: "a.sh" }]);
  });
});
