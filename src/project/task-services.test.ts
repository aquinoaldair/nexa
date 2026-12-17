import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { ComposeConfig } from "./docker-tests.js";
import { composeFiles, createDatabaseScript, engineOf, overrideYaml, readyScript, servicesNetwork, servicesProject } from "./task-services.js";

// Como ficein: MySQL con nombre fijo, puerto publicado, sus datos en un volumen y un script de inicio.
const ficein: ComposeConfig = {
  name: "ficein-v2",
  services: {
    mysql: {
      image: "mysql:8.0.36",
      container_name: "ficein-mysql",
      volumes: [
        { type: "volume", source: "mysql_data", target: "/var/lib/mysql" },
        { type: "bind", source: "/home/x/ficein/docker/mysql/init", target: "/docker-entrypoint-initdb.d", read_only: true },
      ],
      networks: { default: { aliases: ["base"] } } as Record<string, unknown>,
    },
    pg: { image: "postgres:17", volumes: [{ type: "bind", source: "/home/x/datos", target: "/var/lib/postgresql/data" }] },
  },
};

// `!reset` y `!override` son etiquetas de Compose: para leer el YAML aquí, se tratan como valores normales.
const customTags = ["reset", "override"].flatMap((tag) =>
  (["seq", "map", "scalar"] as const).map((collection) => ({ tag: `!${tag}`, collection, resolve: (v: unknown) => v })),
);
const read = (yaml: string) => parse(yaml, { customTags: customTags as never });

describe("la copia de los servicios de cada task", () => {
  it("nombre de proyecto y red: solo minúsculas, números, - y _", () => {
    expect(servicesProject("BinniTaxi", "3")).toBe("binnitaxi-nexa-3");
    expect(servicesProject("mi app", "init")).toBe("mi-app-nexa-init");
    expect(servicesNetwork("binnitaxi-nexa-3")).toBe("binnitaxi-nexa-3_nexa");
  });

  it("le quita lo que chocaría con tu entorno: puertos, nombre fijo y los datos", () => {
    const y = overrideYaml(ficein, ["mysql"]);
    expect(y).toContain("ports: !reset []");
    expect(y).toContain("container_name: !reset null");
    const m = read(y).services.mysql;
    expect(m.volumes).toEqual([{ type: "bind", source: "/home/x/ficein/docker/mysql/init", target: "/docker-entrypoint-initdb.d", read_only: true }]);
  });

  it("un bind mount de los datos nunca pasa: la copia abriría los archivos de tu base de desarrollo", () => {
    const y = overrideYaml(ficein, ["pg"]);
    expect(y).toContain("volumes: !reset []");
    expect(y).not.toContain("/home/x/datos");
  });

  it("solo en la red del task, y la encuentran con sus mismos nombres (container_name y alias)", () => {
    const doc = read(overrideYaml(ficein, ["mysql"]));
    expect(doc.services.mysql.networks).toEqual({ nexa: { aliases: ["ficein-mysql", "base"] } });
    expect(doc.networks).toEqual({ nexa: {} });
  });

  it("reconoce el motor por la imagen", () => {
    expect(engineOf("postgres:17.4-bookworm")).toBe("postgres");
    expect(engineOf("postgis/postgis:16-3.4")).toBe("postgres");
    expect(engineOf("mysql:8.0.36")).toBe("mysql");
    expect(engineOf("mariadb:11")).toBe("mysql");
    expect(engineOf("redis:7")).toBeNull();
  });

  it("espera por TCP (no por el socket: el servidor temporal del arranque solo escucha ahí)", () => {
    expect(readyScript("postgres")).toContain("pg_isready -q -h 127.0.0.1");
    expect(readyScript("mysql")).toContain("ping -h 127.0.0.1");
  });

  it("crea la base con las credenciales que la imagen tiene en su entorno, sin que nexa las vea", () => {
    const pg = createDatabaseScript("postgres", "binnitaxi_test");
    expect(pg).toContain("createdb -U \"${POSTGRES_USER:-postgres}\" binnitaxi_test");
    expect(pg).toContain("grep -q 1 ||"); // si ya existe, no falla
    const my = createDatabaseScript("mysql", "ficein_test");
    expect(my).toContain("CREATE DATABASE IF NOT EXISTS \\`ficein_test\\`");
    expect(my).toContain("GRANT ALL ON \\`ficein_test\\`.* TO '$user'@'%'");
    expect(my).not.toMatch(/secret|password=/i);
  });

  it("usa los mismos archivos de compose que el proyecto: el principal y su override", () => {
    expect(composeFiles((f) => f === "compose.yaml")).toEqual(["compose.yaml"]);
    expect(composeFiles((f) => ["docker-compose.yml", "docker-compose.override.yml"].includes(f))).toEqual(["docker-compose.yml", "docker-compose.override.yml"]);
    expect(composeFiles(() => false)).toEqual([]);
  });
});
