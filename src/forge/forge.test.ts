import { describe, expect, it } from "vitest";
import { github } from "./github.js";
import { gitlab } from "./gitlab.js";
import { forgeFromHost, parseRemote } from "./remote.js";
import type { Cli } from "./types.js";

// Una CLI falsa: anota cada llamada y responde según el comando.
function fakeCli(answer: (args: string[], input?: string) => string) {
  const calls: { args: string[]; input?: string }[] = [];
  const cli: Cli = (args, input) => {
    calls.push({ args, input });
    return answer(args, input);
  };
  return { cli, calls };
}

describe("remoto: de qué forja es", () => {
  it.each([
    ["git@github.com:aquinoaldair/nexa.git", "github.com", "aquinoaldair/nexa"],
    ["https://github.com/aquinoaldair/nexa", "github.com", "aquinoaldair/nexa"],
    ["git@vcs.789.com.mx:aldair.antonio/ficein-v2.git", "vcs.789.com.mx", "aldair.antonio/ficein-v2"],
    ["ssh://git@gitlab.empresa.com:2222/grupo/sub/app.git", "gitlab.empresa.com", "grupo/sub/app"],
    ["https://oauth2:token@gitlab.com/grupo/app.git", "gitlab.com", "grupo/app"],
  ])("%s", (url, host, path) => {
    expect(parseRemote(url)).toEqual({ host, path });
  });

  it("una URL que no es de git", () => {
    expect(parseRemote("/home/yo/repo")).toBeNull();
  });

  it("el host delata la forja; un GitLab con otro nombre no se adivina", () => {
    expect(forgeFromHost("github.com")).toBe("github");
    expect(forgeFromHost("gitlab.com")).toBe("gitlab");
    expect(forgeFromHost("gitlab.empresa.com")).toBe("gitlab");
    expect(forgeFromHost("git-gitlab.empresa.com")).toBe("gitlab");
    expect(forgeFromHost("vcs.789.com.mx")).toBeNull();
    expect(forgeFromHost("notgitlabby.com")).toBeNull();
  });
});

describe("GitHub (gh)", () => {
  it("crea el issue y saca el número de la URL", () => {
    const { cli, calls } = fakeCli(() => "https://github.com/a/b/issues/12\n".trim());
    expect(github(cli).createIssue("Título", "cuerpo")).toEqual({ number: 12, url: "https://github.com/a/b/issues/12" });
    expect(calls[0]).toEqual({ args: ["issue", "create", "--title", "Título", "--body-file", "-"], input: "cuerpo" });
  });

  it("los PRs: solo los de las ramas pedidas, con su estado y último commit", () => {
    const { cli } = fakeCli(() =>
      JSON.stringify([
        { number: 3, state: "MERGED", headRefName: "task/2-a", headRefOid: "abc", url: "u3" },
        { number: 4, state: "OPEN", headRefName: "otra", headRefOid: "def", url: "u4" },
      ]),
    );
    expect(github(cli).prs(["task/2-a"])).toEqual([{ number: 3, state: "MERGED", branch: "task/2-a", headSha: "abc", url: "u3" }]);
  });

  it("cuándo se abrieron y se unieron los PRs pedidos", () => {
    const { cli } = fakeCli(() =>
      JSON.stringify([
        { number: 3, state: "MERGED", createdAt: "a", mergedAt: "b" },
        { number: 4, state: "OPEN", createdAt: "c", mergedAt: null },
        { number: 9, state: "OPEN", createdAt: "d", mergedAt: null },
      ]),
    );
    expect(github(cli).prDates([3, 4])).toEqual([
      { number: 3, state: "MERGED", createdAt: "a", mergedAt: "b" },
      { number: 4, state: "OPEN", createdAt: "c", mergedAt: null },
    ]);
  });

  it("actualiza el PR con la API (no con gh pr edit) y el archivo va en /blob/", () => {
    const { cli, calls } = fakeCli(() => "");
    const f = github(cli);
    f.updatePr(7, "t", "b");
    expect(calls[0]!.args).toEqual(["api", "-X", "PATCH", "repos/{owner}/{repo}/pulls/7", "--input", "-"]);
    expect(JSON.parse(calls[0]!.input!)).toEqual({ title: "t", body: "b" });
    expect(f.fileUrl("https://github.com/a/b", "task/1-x", "specs/1-x/spec.md")).toBe("https://github.com/a/b/blob/task/1-x/specs/1-x/spec.md");
  });

  it("si gh no tiene acceso, lo dice", () => {
    const { cli } = fakeCli(() => {
      throw new Error("no auth");
    });
    expect(() => github(cli).repoUrl()).toThrow(/gh auth status/);
    expect(github(cli).issueClosed(3)).toBeNull();
    expect(github(cli).issueBody(3)).toBeNull();
  });
});

describe("GitLab (glab api)", () => {
  const remote = { host: "vcs.789.com.mx", path: "aldair.antonio/ficein-v2" };
  const project = "projects/aldair.antonio%2Fficein-v2";

  it("cada llamada va al host y al proyecto del remoto, no a lo que glab adivine", () => {
    const { cli, calls } = fakeCli(() => JSON.stringify({ web_url: "https://vcs.789.com.mx/aldair.antonio/ficein-v2" }));
    expect(gitlab(cli, remote).repoUrl()).toBe("https://vcs.789.com.mx/aldair.antonio/ficein-v2");
    expect(calls[0]!.args).toEqual(["api", "--hostname", "vcs.789.com.mx", "-X", "GET", project]);
  });

  it("crea el issue: el número es el iid (el que se ve en la página)", () => {
    const { cli, calls } = fakeCli(() => JSON.stringify({ id: 99881, iid: 14, web_url: "https://vcs/x/-/issues/14" }));
    expect(gitlab(cli, remote).createIssue("Título", "cuerpo")).toEqual({ number: 14, url: "https://vcs/x/-/issues/14" });
    expect(calls[0]!.args).toEqual(["api", "--hostname", "vcs.789.com.mx", "-X", "POST", `${project}/issues`, "--input", "-"]);
    expect(JSON.parse(calls[0]!.input!)).toEqual({ title: "Título", description: "cuerpo" });
  });

  it("lee el texto del issue (description); si no puede, null", () => {
    const { cli, calls } = fakeCli(() => JSON.stringify({ iid: 14, description: "📋 Tarea en commander: #9104" }));
    expect(gitlab(cli, remote).issueBody(14)).toBe("📋 Tarea en commander: #9104");
    expect(calls[0]!.args.slice(3)).toEqual(["-X", "GET", `${project}/issues/14`]);
    expect(gitlab(fakeCli(() => JSON.stringify({ iid: 14, description: null })).cli, remote).issueBody(14)).toBe("");
    expect(gitlab(fakeCli(() => { throw new Error("404"); }).cli, remote).issueBody(14)).toBeNull();
  });

  it("edita el issue sin cambiar el título si no se pide", () => {
    const { cli, calls } = fakeCli(() => "{}");
    gitlab(cli, remote).editIssue(14, { body: "nuevo" });
    expect(calls[0]!.args.slice(3)).toEqual(["-X", "PUT", `${project}/issues/14`, "--input", "-"]);
    expect(JSON.parse(calls[0]!.input!)).toEqual({ description: "nuevo" });
  });

  it("los MRs de cada rama, con los estados de GitLab traducidos", () => {
    const { cli, calls } = fakeCli((args) =>
      args.at(-1)!.includes("task%2F1-a")
        ? JSON.stringify([{ iid: 5, state: "merged", source_branch: "task/1-a", sha: "s5", web_url: "w5" }])
        : JSON.stringify([{ iid: 6, state: "opened", source_branch: "task/2-b", sha: "s6", web_url: "w6" }]),
    );
    expect(gitlab(cli, remote).prs(["task/1-a", "task/2-b"])).toEqual([
      { number: 5, state: "MERGED", branch: "task/1-a", headSha: "s5", url: "w5" },
      { number: 6, state: "OPEN", branch: "task/2-b", headSha: "s6", url: "w6" },
    ]);
    expect(calls[0]!.args.at(-1)).toBe(`${project}/merge_requests?state=all&per_page=100&source_branch=task%2F1-a`);
  });

  it("los MRs de un task salen de su issue, sin los que solo lo mencionan", () => {
    const mr = (iid: number, source_branch: string) => ({ iid, state: "merged", source_branch, target_branch: "main", sha: "s", web_url: "w" });
    const { cli, calls } = fakeCli(() => JSON.stringify([mr(6, "task/5-a"), mr(7, "task/6-b"), mr(8, "task/50-c")]));
    expect(gitlab(cli, remote).taskPrs(5)).toEqual([{ number: 6, state: "MERGED", branch: "task/5-a", headSha: "s", url: "w", base: "main" }]);
    expect(calls[0]!.args.at(-1)).toBe(`${project}/issues/5/related_merge_requests?per_page=100`);
    expect(gitlab(fakeCli(() => JSON.stringify(mr(45, "x"))).cli, remote).pullRequest(45)).toMatchObject({ number: 45, base: "main" });
  });

  it("cuándo se abrieron y se unieron los MRs pedidos, en una sola consulta", () => {
    const { cli, calls } = fakeCli(() => JSON.stringify([{ iid: 5, state: "merged", created_at: "a", merged_at: "b" }]));
    expect(gitlab(cli, remote).prDates([5, 6])).toEqual([{ number: 5, state: "MERGED", createdAt: "a", mergedAt: "b" }]);
    expect(calls.map((c) => c.args.at(-1))).toEqual([`${project}/merge_requests?state=all&per_page=100&iids%5B%5D=5&iids%5B%5D=6`]);
  });

  it("crea el MR hacia la rama base y actualiza uno abierto", () => {
    const { cli, calls } = fakeCli(() => JSON.stringify({ iid: 8, web_url: "https://vcs/x/-/merge_requests/8" }));
    const f = gitlab(cli, remote);
    expect(f.createPr("main", "task/3-c", "feat: algo", "cuerpo")).toBe("https://vcs/x/-/merge_requests/8");
    expect(JSON.parse(calls[0]!.input!)).toEqual({ source_branch: "task/3-c", target_branch: "main", title: "feat: algo", description: "cuerpo" });
    f.updatePr(8, "t", "b");
    expect(calls[1]!.args.slice(3, 6)).toEqual(["-X", "PUT", `${project}/merge_requests/8`]);
  });

  it("el archivo va en /-/blob/ y se llama MR", () => {
    const f = gitlab(fakeCli(() => "").cli, remote);
    expect(f.fileUrl("https://vcs/x", "task/1-a", "specs/1-a/spec.md")).toBe("https://vcs/x/-/blob/task/1-a/specs/1-a/spec.md");
    expect(f.pr).toBe("MR");
  });

  it("sin sesión de glab en ese host, dice cómo revisarla", () => {
    const { cli } = fakeCli(() => {
      throw new Error("401 Unauthorized");
    });
    expect(() => gitlab(cli, remote).repoUrl()).toThrow(/glab auth status --hostname vcs\.789\.com\.mx/);
  });
});

describe("subir imágenes para el PR", () => {
  it("GitLab las sube al proyecto con --form y devuelve su dirección", () => {
    const remote = { host: "gitlab.example.com", path: "equipo/tienda" };
    const { cli, calls } = fakeCli(() =>
      JSON.stringify({ alt: "inicio", url: "/uploads/abc123/inicio.png", markdown: "![inicio](/uploads/abc123/inicio.png)" }),
    );
    expect(gitlab(cli, remote).uploadImage("/w/.nexa/capturas/inicio.png")).toBe("/uploads/abc123/inicio.png");
    expect(calls[0]!.args).toEqual([
      "api", "--hostname", "gitlab.example.com", "-X", "POST", "projects/equipo%2Ftienda/uploads", "--form", "file=@/w/.nexa/capturas/inicio.png",
    ]);
    expect(calls[0]!.input).toBeUndefined();
  });

  it("GitLab sin dirección en la respuesta es un error, no una imagen rota", () => {
    const { cli } = fakeCli(() => "{}");
    expect(() => gitlab(cli, { host: "gitlab.example.com", path: "equipo/tienda" }).uploadImage("/w/a.png")).toThrow(/dirección/);
  });

  it("GitHub no tiene API para eso: null, sin llamar a gh", () => {
    const { cli, calls } = fakeCli(() => "");
    expect(github(cli).uploadImage("/w/a.png")).toBeNull();
    expect(calls).toEqual([]);
  });
});
