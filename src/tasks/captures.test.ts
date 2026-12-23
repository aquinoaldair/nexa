import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CAPTURES_DIR,
  imageKind,
  markCaptures,
  MAX_BYTES,
  MAX_CAPTURES,
  orderCaptures,
  readCaptures,
  resetCaptures,
  titleFromFile,
} from "./captures.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

describe("imageKind", () => {
  it("reconoce PNG y JPEG por sus primeros bytes, no por el nombre", () => {
    expect(imageKind(PNG)).toBe("png");
    expect(imageKind(JPEG)).toBe("jpeg");
    expect(imageKind(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(imageKind(Buffer.from([]))).toBeNull();
  });
});

describe("titleFromFile", () => {
  it("quita la extensión y los guiones", () => {
    expect(titleFromFile("inicio-computadora.png")).toBe("inicio computadora");
    expect(titleFromFile("menu_celular.JPG")).toBe("menu celular");
  });
});

describe("orderCaptures", () => {
  const files = ["a.png", "b.png", "c.png"];

  it("sigue el orden y los títulos de capturas.json; las que no menciona van al final", () => {
    const manifest = JSON.stringify([
      { archivo: "c.png", titulo: "Página principal · computadora (1280×800)" },
      { archivo: "a.png", titulo: "" },
    ]);
    expect(orderCaptures(files, manifest)).toEqual({
      items: [
        { file: "c.png", title: "Página principal · computadora (1280×800)" },
        { file: "a.png", title: "a" },
        { file: "b.png", title: "b" },
      ],
      problems: [],
    });
  });

  it("sin capturas.json, en orden alfabético con su nombre como título", () => {
    expect(orderCaptures(files, null).items.map((i) => i.file)).toEqual(files);
  });

  it("no acepta rutas, archivos que no están ni repetidos", () => {
    const manifest = JSON.stringify([
      { archivo: "../../.env", titulo: "x" },
      { archivo: "sub/a.png", titulo: "x" },
      { archivo: "z.png", titulo: "x" },
      { archivo: "a.png", titulo: "A" },
      { archivo: "a.png", titulo: "otra vez" },
    ]);
    const r = orderCaptures(files, manifest);
    expect(r.items.map((i) => i.file)).toEqual(["a.png", "b.png", "c.png"]);
    expect(r.items[0]!.title).toBe("A");
    expect(r.problems).toHaveLength(4);
    expect(r.problems[0]).toMatch(/solo un nombre de archivo/);
    expect(r.problems[2]).toMatch(/z\.png, pero no es una imagen/);
  });

  it("un capturas.json roto no detiene nada: usa los nombres", () => {
    const r = orderCaptures(files, "{no es json");
    expect(r.items.map((i) => i.file)).toEqual(files);
    expect(r.problems[0]).toMatch(/no es una lista JSON/);
  });
});

describe("la carpeta de capturas", () => {
  let root = "";
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const setup = () => {
    root = mkdtempSync(join(tmpdir(), "nexa-capturas-"));
    return join(root, CAPTURES_DIR);
  };

  it("resetCaptures la vacía y la deja lista", () => {
    const dir = setup();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "vieja.png"), PNG);
    expect(resetCaptures(root)).toBe(dir);
    expect(readCaptures(root)).toEqual({ captures: [], commit: null, problems: [] });
  });

  it("markCaptures anota el commit solo si hay imágenes", () => {
    const dir = setup();
    resetCaptures(root);
    expect(markCaptures(root, "abc1234")).toBe(0);
    expect(readCaptures(root).commit).toBeNull();
    writeFileSync(join(dir, "inicio.png"), PNG);
    expect(markCaptures(root, "abc1234")).toBe(1);
    expect(readFileSync(join(dir, "commit"), "utf8")).toBe("abc1234\n");
    expect(readCaptures(root).commit).toBe("abc1234");
    writeFileSync(join(dir, "falsa.png"), "no soy imagen");
    expect(markCaptures(root, "abc1234")).toBe(1);
  });

  it("solo sube imágenes de verdad y chicas, y avisa de las demás", () => {
    const dir = setup();
    resetCaptures(root);
    writeFileSync(join(dir, "bien.png"), PNG);
    writeFileSync(join(dir, "foto.jpg"), JPEG);
    writeFileSync(join(dir, "falsa.png"), "no soy imagen");
    writeFileSync(join(dir, "enorme.png"), Buffer.concat([PNG, Buffer.alloc(MAX_BYTES)]));
    writeFileSync(join(dir, "notas.txt"), "ignorado");
    const r = readCaptures(root);
    expect(r.captures.map((c) => c.file)).toEqual(["bien.png", "foto.jpg"]);
    expect(r.captures[0]!.path).toBe(join(dir, "bien.png"));
    expect(r.problems.join("\n")).toMatch(/enorme\.png pesa más de 5 MB/);
    expect(r.problems.join("\n")).toMatch(/falsa\.png no es una imagen/);
  });

  it(`sube como mucho ${MAX_CAPTURES}`, () => {
    const dir = setup();
    resetCaptures(root);
    for (let i = 0; i < MAX_CAPTURES + 2; i++) writeFileSync(join(dir, `c${String(i).padStart(2, "0")}.png`), PNG);
    const r = readCaptures(root);
    expect(r.captures).toHaveLength(MAX_CAPTURES);
    expect(r.problems).toEqual([`hay más de ${MAX_CAPTURES} capturas: solo subo las primeras ${MAX_CAPTURES}`]);
  });

  it("sin carpeta, no hay capturas", () => {
    setup();
    expect(readCaptures(root)).toEqual({ captures: [], commit: null, problems: [] });
  });
});
