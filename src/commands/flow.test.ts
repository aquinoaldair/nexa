// Los flujos completos de `task new`, `task open` y `task run` con el CLI de verdad: Git local, un gh
// falso y agentes falsos. El remoto parece GitHub, pero un ssh falso lo atiende desde una carpeta.

import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// nexa compilado aparte (no en dist/, que puede estar viejo), con sus prompts al lado como en el paquete.
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const BUILD = join(REPO, "node_modules/.cache/nexa-flow");
const CLI = join(BUILD, "dist/cli.js");
const T = 60_000;

beforeAll(() => {
  rmSync(BUILD, { recursive: true, force: true });
  mkdirSync(BUILD, { recursive: true });
  for (const f of ["prompts", "package.json"]) symlinkSync(join(REPO, f), join(BUILD, f));
  execFileSync(process.execPath, [join(REPO, "node_modules/typescript/bin/tsc"), "--outDir", join(BUILD, "dist")], { cwd: REPO });
  // El límite del coder se pide en minutos (mínimo 1): aquí la prueba dice cuánto dura uno.
  const file = join(BUILD, "dist/commands/task-run.js");
  const code = readFileSync(file, "utf8");
  expect(code).toContain("minutes * 60_000");
  writeFileSync(file, code.replace("minutes * 60_000", "minutes * Number(process.env.MINUTO ?? 60_000)"));
}, T);

const spec = (title: string) => `# ${title}

## Problema
Falta.

## Qué debe hacer
- Algo.

## Criterios de aceptación

### CA-1 — Uno
- Dado un caso
- Cuando pasa
- Entonces vale 1

## Fuera de alcance
- Lo demás.

## Contexto del código
- a.txt

## Supuestos
- Ninguno.
`;

const dirs: string[] = [];
afterAll(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function world() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "nexa-flow-")));
  dirs.push(dir);
  const bin = join(dir, "bin");
  mkdirSync(join(dir, "srv/yo"), { recursive: true });
  mkdirSync(join(dir, "cfg/nexa"), { recursive: true });
  mkdirSync(bin);
  const script = (name: string, body: string) => writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  script("ssh-falso", `[ -f "${dir}/sin-red" ] && exit 255\ncd "${dir}/srv" && eval "\${@: -1}"`);
  script(
    "gh",
    `echo "$1 $2" >> "${dir}/gh.log"
case "$1 $2" in
  "repo view") echo https://github.com/yo/obra;;
  "issue create") cat > "${dir}/issue.tmp"; n=$(cat "${dir}/numero" 2>/dev/null || echo 22); [ -f "${dir}/falla-issue-$n" ] && { echo "HTTP 502" >&2; exit 1; }
    echo $((n+1)) > "${dir}/numero"; mv "${dir}/issue.tmp" "${dir}/issue-$n.md"; echo https://github.com/yo/obra/issues/$n;;
  "issue edit") cat >/dev/null; [ -f "${dir}/falla-edit" ] && { echo "HTTP 502" >&2; exit 1; }; true;;
  "pr list") [ -f "${dir}/prs.json" ] && cat "${dir}/prs.json" || echo '[]';;
  "pr view") cat "${dir}/pr-$3.json" 2>/dev/null || { echo "no existe" >&2; exit 1; };;
  "issue view") echo OPEN;;
  "pr create") [ -f "${dir}/falla-pr" ] && { echo "HTTP 502" >&2; exit 1; }; cat > "${dir}/pr.md"; echo https://github.com/yo/obra/pull/30;;
  "api -X") cat >/dev/null; echo '{}';;
  *) exit 1;;
esac`,
  );
  // Cada agente corre lo que la prueba escriba en <rol>.sh; por defecto, no hace nada.
  for (const role of ["redactor", "coder", "revisor"]) {
    script(role, `echo x >> "${dir}/${role}.log"; export PROMPT="\${@: -1}"; [ -f "${dir}/${role}.sh" ] && . "${dir}/${role}.sh"; exit 0`);
  }
  const agent = (r: string) => `  ${r}: { interactive: "${bin}/${r} {prompt}", headless: "${bin}/${r} {permission_flag} {prompt}", permissions: { write: "-w", full: "-f" } }`;
  writeFileSync(
    join(dir, "cfg/nexa/config.yml"),
    `agents:\n${["redactor", "coder", "revisor"].map(agent).join("\n")}\nroles:\n  planner: { agent: redactor }\n  spec_writer: { agent: redactor }\n  coder: { agent: coder }\n  reviewer: { agent: revisor }\n`,
  );
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    XDG_CONFIG_HOME: join(dir, "cfg"),
    XDG_STATE_HOME: join(dir, "state"),
    GIT_SSH_COMMAND: join(bin, "ssh-falso"),
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
  };
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim();
  git(dir, "init", "-q", "--bare", "-b", "main", join(dir, "srv/yo/obra.git"));
  const repo = join(dir, "obra");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "remote", "add", "origin", "git@github.com:yo/obra.git");
  writeFileSync(join(repo, ".nexa.yml"), 'base_branch: main\ncommands:\n  test: "true"\n');
  writeFileSync(join(repo, ".gitignore"), ".nexa/\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "chore: inicio");
  git(repo, "push", "-q", "-u", "origin", "main");

  const args = (a: string[]) => [CLI, ...a];
  const start = (...a: string[]) => startIn(repo, ...a);
  const startIn = (cwd: string, ...a: string[]) => {
    const child = spawn(process.execPath, args(a), { cwd, env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const done = new Promise<{ code: number | null; out: string }>((ok) => child.on("close", (code) => ok({ code, out })));
    return { child, done };
  };
  const nexa = (...a: string[]) => start(...a).done;
  const calls = (name: string) => (existsSync(join(dir, `${name}.log`)) ? readFileSync(join(dir, `${name}.log`), "utf8").trim().split("\n") : []);
  const behave = (role: string, sh: string) => writeFileSync(join(dir, `${role}.sh`), sh);
  const draft = (slug: string, files: Record<string, string>) => {
    mkdirSync(join(repo, ".nexa/drafts", slug), { recursive: true });
    for (const [f, text] of Object.entries(files)) writeFileSync(join(repo, ".nexa/drafts", slug, f), text);
    return join(repo, ".nexa/drafts", slug);
  };
  const task = (n: number, slug: string) => {
    const wt = join(dir, "obra-tasks", `${n}-${slug}`);
    git(repo, "worktree", "add", "-q", "-b", `task/${n}-${slug}`, wt, "origin/main");
    mkdirSync(join(wt, `specs/${n}-${slug}`), { recursive: true });
    writeFileSync(join(wt, `specs/${n}-${slug}/spec.md`), spec(slug));
    git(wt, "add", "-A");
    git(wt, "commit", "-qm", "docs(spec): spec");
    return wt;
  };
  const remoteTasks = () => git(repo, "ls-remote", "--heads", "origin", "refs/heads/task/*");
  const history = () => readFileSync(join(repo, ".nexa/historial.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { history, env, dir, repo, git, nexa, start, startIn, calls, behave, draft, task, remoteTasks };
}

const WORKS = 'echo hecho >> a.txt; git add a.txt; git commit -qm "feat(a): agregar algo"';
const APPROVES = `form=$(grep -oE '\\.nexa/review/[0-9a-f]{40}\\.json' <<<"$PROMPT" | head -1)
echo '{"criterios":[{"id":"CA-1","cumple":true,"evidencia":"a.txt:1"}],"hallazgos":[],"resumen":"bien"}' > "$form"`;

async function waitFor(ok: () => boolean) {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  expect(ok()).toBe(true);
}

describe.concurrent("task new", () => {
  it("N1: con --chat --no-open, seguir la guía deja el borrador y no publica nada", async () => {
    const w = world();
    const guide = await w.nexa("task", "new", "filtro por fecha", "--slug", "filtro", "--chat", "--no-open");
    const cmd = /^ {4}nexa (task new .*)$/m.exec(guide.out)![1]!;
    w.draft("filtro", { "entrevista.md": "# acordado" });
    w.behave("redactor", `cat > .nexa/drafts/filtro/spec.md <<'S'\n${spec("Filtro")}S`);
    const r = await w.nexa(...cmd.replace(/'([^']*)'$/, "$1").split(/ (?=--)|(?<=task) |(?<=new) |(?<=--slug) |(?<=--no-open) /));
    expect(r.out).toContain("Spec aprobada: Filtro");
    expect(r.code).toBe(0);
    expect(existsSync(join(w.repo, ".nexa/drafts/filtro/spec.md"))).toBe(true);
    expect(w.calls("gh")).toEqual([]);
    expect(w.remoteTasks()).toBe("");
  }, T);

  it("N2: si el redactor no escribe, la spec anterior no pasa por nueva; si la reescribe igual, sí", async () => {
    const w = world();
    const d = w.draft("csv", { "entrevista.md": "# exportar a CSV", "spec.md": spec("Marcador") });
    const r = await w.nexa("task", "new", "csv", "--slug", "csv", "--reuse-interview");
    expect(r.code).toBe(1);
    expect(r.out).toContain("no escribió la spec en 3 intentos");
    expect(readFileSync(join(d, "spec.md"), "utf8")).toBe(spec("Marcador"));
    expect(w.calls("gh")).toEqual([]);

    w.behave("redactor", `cat > .nexa/drafts/csv/spec.md <<'S'\n${spec("Marcador")}S`);
    expect((await w.nexa("task", "new", "csv", "--slug", "csv", "--reuse-interview", "--no-open")).code).toBe(0);
  }, T);
});

describe.concurrent("task new: la spec contra la entrevista", () => {
  const args = ["task", "new", "borrar", "--slug", "borrar", "--reuse-interview"];
  const setup = () => {
    const w = world();
    w.draft("borrar", { "entrevista.md": "# solo un admin puede borrar" });
    // Agrega los permisos solo cuando se lo piden.
    w.behave(
      "redactor",
      `cat > .nexa/drafts/borrar/spec.md <<'S'\n${spec("Borrar")}S
grep -q 'solo un admin' <<<"$PROMPT" && [ ! -f "${w.dir}/terco" ] && echo '- Solo un admin puede borrar.' >> .nexa/drafts/borrar/spec.md; true`,
    );
    w.behave(
      "revisor",
      `form=.nexa/review/spec-borrar.json; grep -q 'admin' .nexa/drafts/borrar/spec.md && e=cubierto || e=falta
echo "{\\"acuerdos\\":[{\\"acuerdo\\":\\"solo un admin borra\\",\\"estado\\":\\"$e\\",\\"detalle\\":\\"solo un admin\\"}],\\"agregados\\":[]}" > $form`,
    );
    return w;
  };

  it("si falta un acuerdo, el redactor lo corrige y el task se abre", async () => {
    const w = setup();
    const r = await w.nexa(...args);
    expect(r.out).toContain("Falta: solo un admin borra");
    expect(r.out).toContain("dice lo que se acordó (1 punto)");
    expect(r.out).toContain("Task #22 abierto");
    expect(w.calls("redactor")).toHaveLength(2);
  }, T);

  it("si no lo corrige, no se publica nada y dice cómo seguir", async () => {
    const w = setup();
    writeFileSync(join(w.dir, "terco"), "");
    const r = await w.nexa(...args);
    expect(r.code).toBe(1);
    expect(r.out).toContain("no recoge todo lo acordado");
    expect(r.out).toContain("nexa task open borrar");
    expect(w.calls("redactor")).toHaveLength(3);
    expect(w.calls("gh")).toEqual([]);
    expect(existsSync(join(w.repo, ".nexa/drafts/borrar/spec.md"))).toBe(true);
  }, T);

  it("si la comparación falla o toca la spec, avisa, la restaura y sigue", async () => {
    const w = setup();
    w.behave("revisor", "echo basura > .nexa/drafts/borrar/spec.md");
    const r = await w.nexa(...args, "--no-open");
    expect(r.code).toBe(0);
    expect(r.out).toContain("No pude comparar la spec");
    expect(readFileSync(join(w.repo, ".nexa/drafts/borrar/spec.md"), "utf8")).toBe(spec("Borrar"));
  }, T);

  it("--chat --continue da la guía para retomar, sin borrar lo acordado", async () => {
    const w = setup();
    const blocked = await w.nexa("task", "new", "borrar", "--chat");
    expect(blocked.out).toContain("--chat --continue");
    const r = await w.nexa("task", "new", "borrar", "--chat", "--continue", "--no-open");
    expect(r.code).toBe(0);
    expect(r.out).toContain("dudas abiertas");
    expect(r.out).toContain("--reuse-interview --no-open 'borrar'");
    expect(r.out).not.toContain("/exit");
    expect(readFileSync(join(w.repo, ".nexa/drafts/borrar/entrevista.md"), "utf8")).toContain("admin");
  }, T);
});

describe.concurrent("task open", () => {
  it("N3: ve la rama que otra máquina acaba de subir, y un nombre parecido no estorba", async () => {
    const w = world();
    const other = join(w.dir, "otra");
    w.git(w.dir, "clone", "-q", "git@github.com:yo/obra.git", other);
    w.git(other, "push", "-q", "origin", "HEAD:refs/heads/task/77-reporte-ventas");
    w.git(other, "push", "-q", "origin", "HEAD:refs/heads/task/78-pagos");
    w.draft("ventas", { "spec.md": spec("Ventas") });
    const d = w.draft("pagos", { "spec.md": spec("Pagos") });

    const taken = await w.nexa("task", "open", "pagos");
    expect(taken.code).toBe(1);
    expect(taken.out).toContain("Ya existe el task #78");
    expect(existsSync(join(d, "spec.md"))).toBe(true);
    expect(w.calls("gh")).not.toContain("issue create");

    expect((await w.nexa("task", "open", "ventas")).code).toBe(0);
    expect(w.remoteTasks()).toContain("task/22-ventas");
  }, T);

  it("si solo falla el link en el issue, avisa y el task queda abierto", async () => {
    const w = world();
    writeFileSync(join(w.dir, "falla-edit"), "");
    const d = w.draft("ventas", { "spec.md": spec("Ventas") });
    const r = await w.nexa("task", "open", "ventas");
    expect(r.code).toBe(0);
    expect(r.out).toContain("No pude poner el link");
    expect(r.out).toContain("Task #22 abierto");
    expect(r.out).not.toContain("branch -D");
    expect(existsSync(d)).toBe(false);
  }, T);
});

describe.concurrent("task run", () => {
  it("un task en orden se entrega, y el candado se suelta", async () => {
    const w = world();
    w.task(13, "pago");
    w.behave("coder", WORKS);
    w.behave("revisor", APPROVES);
    const r = await w.nexa("task", "run", "13");
    expect(r.out).toContain("✓ ENTREGADO en 1 intento");
    expect(readdirSync(join(w.repo, ".nexa/locks"))).toEqual([]);
  }, T);

  it("R1: si la carpeta del 13 tiene activa la rama del 14, no arranca", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    w.git(w.repo, "worktree", "remove", "--force", w.task(14, "otro"));
    w.git(wt, "switch", "-q", "task/14-otro");
    const r = await w.nexa("task", "run", "13");
    expect(r.code).toBe(1);
    expect(r.out).toContain("tiene activa la rama task/14-otro");
    expect(w.calls("coder")).toEqual([]);
    expect(w.calls("gh")).toEqual([]);
  }, T);

  it("R1: si el coder cambia de rama, no se publica nada", async () => {
    const w = world();
    w.task(13, "pago");
    w.behave("coder", `${WORKS}; git switch -qc task/14-otro`);
    const r = await w.nexa("task", "run", "13");
    expect(r.code).toBe(1);
    expect(r.out).toContain("El coder cambió de rama");
    expect(w.remoteTasks()).toBe("");
  }, T);

  it("con el PR ya unido no programa; con uno abierto, lo actualiza y lo dice", async () => {
    const w = world();
    w.task(13, "pago");
    const pr = (state: string) =>
      writeFileSync(join(w.dir, "prs.json"), JSON.stringify([{ number: 8, state, headRefName: "task/13-pago", headRefOid: "x", url: "https://github.com/yo/obra/pull/8" }]));
    pr("MERGED");
    const merged = await w.nexa("task", "run", "13");
    expect(merged.code).toBe(1);
    expect(merged.out).toContain("ya se unió");
    expect(w.calls("coder")).toEqual([]);
    pr("OPEN");
    w.behave("coder", WORKS);
    w.behave("revisor", APPROVES);
    const open = await w.nexa("task", "run", "13");
    expect(open.out).toContain("Se actualizó el PR #8");
    expect(open.out).toContain("No se comprobó: build, lint, e2e");
  }, T);

  it("si solo falla abrir el PR, dice que se entregue con task submit, y eso no llama al coder", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    w.behave("coder", WORKS);
    w.behave("revisor", APPROVES);
    writeFileSync(join(w.dir, "falla-pr"), "");
    const r = await w.nexa("task", "run", "13");
    expect(r.code).toBe(1);
    expect(r.out).toContain(`cd '${wt}' && nexa task submit`);
    expect(w.remoteTasks()).toContain("task/13-pago");
    rmSync(join(w.dir, "falla-pr"));
    const again = await w.startIn(wt, "task", "submit").done;
    expect(again.out).toContain("✓ ENTREGADO");
    expect(w.calls("coder")).toHaveLength(1);
  }, T);

  it("si al coder se le acaba el tiempo y tocó la spec, no hay otro intento", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    writeFileSync(join(wt, ".nexa.yml"), "base_branch: main\nlimits:\n  coder_minutes: 1\n");
    w.git(wt, "commit", "-qam", "chore: limite");
    w.behave("coder", "echo '- otra cosa' >> specs/13-pago/spec.md; sleep 30");
    w.env.MINUTO = "1500";
    const r = await w.nexa("task", "run", "13");
    expect(r.out).toContain("El coder modificó la spec");
    expect(w.calls("coder")).toHaveLength(1);
  }, T);

  it("R2: dos corridas del mismo task lanzan un solo coder; otro task sí puede correr", async () => {
    const w = world();
    w.task(13, "pago");
    w.task(14, "otro");
    w.behave("coder", `case "$PWD" in *13-pago) while [ ! -f "${w.dir}/sigue" ]; do sleep 0.1; done;; esac; ${WORKS}`);
    w.behave("revisor", APPROVES);
    const runs = [w.start("task", "run", "13"), w.start("task", "run", "13")];
    const loser = await Promise.race(runs.map((r) => r.done));
    expect(loser.code).toBe(1);
    expect(loser.out).toContain("ya se está ejecutando");
    expect((await w.nexa("task", "run", "14")).code).toBe(0);
    writeFileSync(join(w.dir, "sigue"), "");
    const codes = (await Promise.all(runs.map((r) => r.done))).map((r) => r.code).sort();
    expect(codes).toEqual([0, 1]);
    expect(w.calls("coder")).toHaveLength(2); // uno del 13 y uno del 14
  }, T);

  it("R3: con un archivo tuyo sin commit, no arranca ni lo toca", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    writeFileSync(join(wt, "pendiente.txt"), "mío");
    writeFileSync(join(w.repo, "otra-cosa.txt"), "esto no estorba");
    for (let i = 0; i < 2; i++) {
      const r = await w.nexa("task", "run", "13");
      expect(r.code).toBe(1);
      expect(r.out).toContain("pendiente.txt");
    }
    expect(readFileSync(join(wt, "pendiente.txt"), "utf8")).toBe("mío");
    expect(w.calls("coder")).toEqual([]);
  }, T);

  it("R3: tras un corte, retoma sola lo que dejó el coder; si tú lo cambiaste, se detiene", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    w.behave("coder", "echo a-medias > nuevo.txt; sleep 60");
    const { child, done } = w.start("task", "run", "13");
    await waitFor(() => existsSync(join(wt, "nuevo.txt")) && readFileSync(join(wt, "nuevo.txt"), "utf8") !== "");
    child.kill("SIGTERM");
    await done;
    expect(readdirSync(join(w.repo, ".nexa/locks"))).toEqual([]);

    appendFileSync(join(wt, "nuevo.txt"), "y algo mío\n");
    expect((await w.nexa("task", "run", "13")).out).toContain("pueden ser tuyos");
    expect(w.calls("coder")).toHaveLength(1);

    writeFileSync(join(wt, "nuevo.txt"), "a-medias\n");
    w.behave("coder", `grep -q 'nuevo.txt' <<<"$PROMPT" || exit 3; git add -A; git commit -qm "feat(a): terminar"`);
    w.behave("revisor", APPROVES);
    const r = await w.nexa("task", "run", "13");
    expect(r.out).toContain("Retomo 1 archivo sin commit");
    expect(r.out).toContain("✓ ENTREGADO");
  }, T);
});

// Un redactor que escribe la spec del borrador que le piden, con el nombre de la parte.
const WRITES = `d=$(grep -oE '\\.nexa/drafts/[a-z0-9-]+/spec\\.md' <<<"$PROMPT" | head -1); n=$(basename $(dirname $d)); echo $n >> "$HOJAS"
cat > $d <<S\n${spec("Hacer $n")}S`;

describe.concurrent("un trabajo dividido en partes", () => {
  const part = (title: string, deps = "Ninguna") => `# Resumen de la entrevista: ${title}\n\n## Problema\nx\n\n## Depende de\n${deps}\n`;
  const divided = () => {
    const w = world();
    w.env.HOJAS = join(w.dir, "hojas");
    const d = w.draft("pagos", { "entrevista.md": "# general" });
    mkdirSync(join(d, "partes"));
    writeFileSync(join(d, "partes/1-registrar.md"), part("Registrar"));
    writeFileSync(join(d, "partes/2-recordar.md"), part("Recordar", "- Parte 1"));
    writeFileSync(join(d, "partes/3-reporte.md"), part("Reporte", "- Parte 1\n- PR #7"));
    w.behave("redactor", WRITES);
    const written = () => readFileSync(w.env.HOJAS!, "utf8").trim().split("\n");
    return { ...w, d, written };
  };
  const args = ["task", "new", "pagos", "--slug", "pagos", "--reuse-interview"];

  it("abre un task por parte, en orden, y cada uno dice de cuál depende", async () => {
    const w = divided();
    const r = await w.nexa(...args);
    expect(r.code).toBe(0);
    expect(w.written()).toEqual(["registrar", "recordar", "reporte"]);
    expect(r.out).toMatch(/#22 Hacer registrar\n\s+▶ ya se puede correr: nexa task run 22/);
    expect(r.out).toMatch(/#24 Hacer reporte\n\s+⛔ espera a que esté unido: #22, PR #7/);
    expect(readFileSync(join(w.dir, "issue-23.md"), "utf8")).toMatch(/^> ⛔ No ejecutar hasta que .*: Task #22 — Hacer registrar\n/);
    expect(readFileSync(join(w.dir, "issue-22.md"), "utf8")).not.toContain("⛔");
    const archived = w.git(w.repo, "show", "task/23-recordar:specs/23-recordar/spec.md");
    expect(archived).toContain("## Depende de\n- Task #22 — Hacer registrar\n");
    expect(archived).toContain("Parte 2 de 3 de «pagos»");
    expect(readdirSync(join(w.repo, ".nexa/drafts"))).toEqual([]);
  }, T);

  it("si una spec falla no publica ninguna, y al repetir sigue donde se quedó", async () => {
    const w = divided();
    w.behave("redactor", `grep -q 'drafts/recordar/spec' <<<"$PROMPT" && [ ! -f "${w.dir}/ya" ] && exit 0; ${WRITES}`);
    const r = await w.nexa(...args);
    expect(r.code).toBe(1);
    expect(r.out).toContain("Falló la parte 2 de 3. No abrí ninguna.");
    expect(w.calls("gh")).toEqual([]);
    const early = await w.nexa("task", "open", "pagos");
    expect(early.out).toContain("Faltan specs por escribir o aprobar: parte 2, parte 3");
    writeFileSync(join(w.dir, "ya"), "");
    expect((await w.nexa(...args)).code).toBe(0);
    expect(w.written()).toEqual(["registrar", "recordar", "reporte"]);
  }, T);

  it("si se corta al abrir, repetir no abre dos veces la misma parte", async () => {
    const w = divided();
    writeFileSync(join(w.dir, "falla-issue-23"), "");
    const r = await w.nexa(...args);
    expect(r.code).toBe(1);
    expect(r.out).toContain("Ya quedaron abiertos: #22. ".trim());
    rmSync(join(w.dir, "falla-issue-23"));
    const again = await w.nexa("task", "open", "pagos");
    expect(again.code).toBe(0);
    expect(w.remoteTasks().split("\n").map((l) => l.split("/task/")[1])).toEqual(["22-registrar", "23-recordar", "24-reporte"]);
  }, T);

  it("con --no-open deja las specs, sin publicar; y no pisa un borrador ajeno", async () => {
    const w = divided();
    const other = w.draft("reporte", { "entrevista.md": "# mío" });
    expect((await w.nexa(...args)).out).toContain('Ya existe un borrador con el nombre "reporte"');
    rmSync(other, { recursive: true });
    const r = await w.nexa(...args, "--no-open");
    expect(r.code).toBe(0);
    expect(r.out).toContain("nexa task open pagos");
    expect(w.calls("gh")).toEqual([]);
    expect((await w.nexa("task", "open", "recordar")).out).toContain("Depende del borrador registrar");
  }, T);
});

describe.concurrent("depender de otro PR", () => {
  const dependent = (dep: string) => {
    const w = world();
    const wt = w.task(13, "aviso");
    const file = join(wt, "specs/13-aviso/spec.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("## Problema", `## Depende de\n- ${dep}\n\n## Problema`));
    w.git(wt, "commit", "-qam", "docs(spec): depende");
    w.behave("coder", WORKS);
    w.behave("revisor", APPROVES);
    const pr = (state: string, base = "main") => ({ number: 8, state, headRefName: "task/12-pago", headRefOid: "x", baseRefName: base, url: "https://github.com/yo/obra/pull/8" });
    return { ...w, pr };
  };

  it("no empieza hasta que el PR del otro task está unido, y el PR lo dice", async () => {
    const w = dependent("Task #12 — Pagar");
    const blocked = async (text: string) => {
      const r = await w.nexa("task", "run", "13");
      expect(r.code).toBe(1);
      expect(r.out).toContain(text);
    };
    await blocked("Córrelo primero: nexa task run 12");
    writeFileSync(join(w.dir, "prs.json"), JSON.stringify([w.pr("OPEN")]));
    await blocked("Únelo primero: https://github.com/yo/obra/pull/8");
    writeFileSync(join(w.dir, "prs.json"), JSON.stringify([w.pr("MERGED", "develop")]));
    await blocked("se unió a develop, no a main");
    expect(w.calls("coder")).toEqual([]);
    expect(w.history()[0]).toMatchObject({ tipo: "detenida", motivo: "depende de otro PR que falta unir" });

    writeFileSync(join(w.dir, "prs.json"), JSON.stringify([w.pr("MERGED")]));
    const r = await w.nexa("task", "run", "13");
    expect(r.out).toContain("✓ ENTREGADO");
    expect(readFileSync(join(w.dir, "pr.md"), "utf8")).toContain("🔗 Depende de: Task #12 — Pagar");
  }, T);

  it("un PR suelto también cuenta; si no se puede consultar, no empieza", async () => {
    const w = dependent("PR #8");
    expect((await w.nexa("task", "run", "13")).out).toMatch(/no pude comprobar si ya se unió .* no existe/);
    writeFileSync(join(w.dir, "pr-8.json"), JSON.stringify(w.pr("MERGED")));
    expect((await w.nexa("task", "run", "13")).code).toBe(0);
  }, T);
});

describe.concurrent("lo último de la rama base", () => {
  // Otra persona sube un commit a main.
  const push = (w: ReturnType<typeof world>, file: string, text: string, branch = "main") => {
    const other = join(w.dir, "otra");
    if (!existsSync(other)) w.git(w.dir, "clone", "-q", "git@github.com:yo/obra.git", other);
    w.git(other, "fetch", "-q");
    w.git(other, "switch", "-q", branch);
    writeFileSync(join(other, file), text);
    w.git(other, "add", "-A");
    w.git(other, "commit", "-qm", "feat: de otra persona");
    w.git(other, "push", "-q");
  };

  it("task run programa sobre lo último de main", async () => {
    const w = world();
    w.task(13, "pago");
    push(w, "nuevo.txt", "x");
    w.behave("coder", `[ -f nuevo.txt ] || exit 3; ${WORKS}`);
    w.behave("revisor", APPROVES);
    const r = await w.nexa("task", "run", "13");
    expect(r.out).toContain("Traje 1 commit de origin/main");
    expect(r.out).toContain("✓ ENTREGADO");
  }, T);

  it("si choca, no deja la unión a medias: la hace el coder", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    writeFileSync(join(wt, "a.txt"), "mío\n");
    w.git(wt, "add", "-A");
    w.git(wt, "commit", "-qm", "feat: a");
    push(w, "a.txt", "de otra persona\n");
    w.behave("coder", `grep -q 'git merge origin/main' <<<"$PROMPT" || exit 3; [ -z "$(git status --porcelain)" ] || exit 4
git merge -q origin/main; echo juntos > a.txt; git add -A; git commit -qm "chore: unir main"`);
    w.behave("revisor", APPROVES);
    const r = await w.nexa("task", "run", "13");
    expect(r.out).toContain("los une el coder (a.txt)");
    expect(r.out).toContain("✓ ENTREGADO en 1 intento");
  }, T);

  it("baja también lo que otra persona subió a la rama del task; si los dos avanzaron, no empieza", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    w.git(wt, "push", "-q", "-u", "origin", "task/13-pago");
    push(w, "ajeno.txt", "x", "task/13-pago");
    w.behave("coder", `[ -f ajeno.txt ] || exit 3; ${WORKS}`);
    w.behave("revisor", APPROVES);
    expect((await w.nexa("task", "run", "13")).out).toContain("✓ ENTREGADO");

    w.git(join(w.dir, "otra"), "pull", "-q");
    push(w, "ajeno.txt", "y", "task/13-pago");
    w.git(wt, "commit", "-q", "--allow-empty", "-m", "chore: local");
    const r = await w.nexa("task", "run", "13");
    expect(r.code).toBe(1);
    expect(r.out).toContain("Júntalos con git pull");
    expect(w.calls("coder")).toHaveLength(1);
  }, T);

  it("sin red no programa", async () => {
    const w = world();
    w.task(13, "pago");
    writeFileSync(join(w.dir, "sin-red"), "");
    const r = await w.nexa("task", "run", "13");
    expect(r.code).toBe(1);
    expect(r.out).toContain("No pude bajar los últimos cambios de origin/main");
    expect(w.calls("coder")).toEqual([]);
  }, T);

  it("la entrevista lee tu carpeta al día, sin tocar tu trabajo", async () => {
    const w = world();
    const chat = (slug: string) => w.nexa("task", "new", slug, "--chat");
    push(w, "nuevo.txt", "x");
    writeFileSync(join(w.repo, "mio.txt"), "mío");
    expect((await chat("uno")).out).toContain("Bajé 1 commit de origin/main a tu carpeta");
    expect(existsSync(join(w.repo, "nuevo.txt"))).toBe(true);

    push(w, "mio.txt", "de otra persona"); // choca con tu archivo sin commit
    const clash = await chat("dos");
    expect(clash.code).toBe(0);
    expect(clash.out).toContain("no los pude bajar");
    expect(readFileSync(join(w.repo, "mio.txt"), "utf8")).toBe("mío");

    w.git(w.repo, "switch", "-qc", "otra-rama");
    expect((await chat("tres")).out).toContain("está en la rama otra-rama, 1 commit atrás de origin/main");
    writeFileSync(join(w.dir, "sin-red"), "");
    const offline = await chat("cuatro");
    expect(offline.code).toBe(0);
    expect(offline.out).toContain("puede ser viejo");
  }, T);
});

describe.concurrent("stats", () => {
  it("cuenta lo que no dejaba rastro: setup que falla, candado, task submit y specs corregidas", async () => {
    const w = world();
    const wt = w.task(13, "pago");
    w.behave("coder", WORKS);
    w.behave("revisor", APPROVES);

    // 1. setup falla: no hay intento.
    const config = readFileSync(join(wt, ".nexa.yml"), "utf8");
    writeFileSync(join(wt, ".nexa.yml"), config + '  setup: "false"\n');
    w.git(wt, "commit", "-qam", "chore: setup");
    expect((await w.nexa("task", "run", "13")).out).toContain("setup falló");
    writeFileSync(join(wt, ".nexa.yml"), config);
    w.git(wt, "commit", "-qam", "chore: sin setup");

    // 2. El PR falla (un intento con error) y se entrega con submit.
    writeFileSync(join(w.dir, "falla-pr"), "");
    await w.nexa("task", "run", "13");
    rmSync(join(w.dir, "falla-pr"));
    expect((await w.startIn(wt, "task", "submit").done).code).toBe(0);

    // 3. Una corrida entregada.
    expect((await w.nexa("task", "run", "13")).code).toBe(0);
    writeFileSync(join(w.dir, "prs.json"), JSON.stringify([{ number: 30, state: "MERGED", createdAt: "2026-12-10T10:00:00Z", mergedAt: "2026-12-10T12:00:00Z" }]));

    // 4. Un redactor que no escribe nada.
    w.draft("nada", { "entrevista.md": "# algo" });
    await w.nexa("task", "new", "nada", "--slug", "nada", "--reuse-interview");

    const events = w.history().filter((e) => e.v === 2);
    expect(events).toMatchObject([
      { tipo: "detenida", motivo: "setup falló", intento: 0, task: 13 },
      { tipo: "submit", task: 13, pr: "https://github.com/yo/obra/pull/30" },
      { tipo: "spec", nombre: "nada", resultado: "rechazada", formato: 3, comparada: false },
    ]);

    // Desde otra carpeta: el proyecto se recuerda.
    const r = await w.startIn(w.dir, "stats", "--json").done;
    const { total, proyectos } = JSON.parse(r.out);
    expect(total.corridas).toMatchObject({ total: 3, entregadas: 1, detenidas: 1, noEmpezaron: 1, sinFinal: 0 });
    expect(total).toMatchObject({ entregasConSubmit: 1, prs: { total: 1, unidos: 1, segMediana: 7200 } });
    expect(proyectos[0].nombre).toBe("obra");
    expect(r.out).not.toContain(w.dir);
    const text = await w.nexa("stats");
    expect(text.out).toContain("Entregadas:           1 de 3");
    expect(text.out).toContain("mediana 2h 0m");
    expect((await w.nexa("task", "history")).out).not.toContain("no se pudo leer");
  }, T);

  it("una corrida que cortas a la mitad queda como interrumpida, una sola vez", async () => {
    const w = world();
    w.task(13, "pago");
    w.behave("coder", "sleep 30");
    const r = w.start("task", "run", "13");
    while (!w.calls("coder").length) await new Promise((ok) => setTimeout(ok, 50));
    const second = await w.nexa("task", "run", "13");
    expect(second.out).toContain("ya se está ejecutando");
    r.child.kill("SIGINT");
    await r.done;
    expect(w.history()).toMatchObject([
      { tipo: "detenida", motivo: "ya se estaba ejecutando", intento: 0 },
      { tipo: "detenida", motivo: "interrumpida", intento: 1 },
    ]);
    expect(w.history()).toHaveLength(2);
  }, T);

  it("si el historial no se puede escribir, el task se entrega igual; si la forja falla, stats avisa", async () => {
    const w = world();
    w.task(13, "pago");
    w.behave("coder", WORKS);
    w.behave("revisor", APPROVES);
    mkdirSync(join(w.repo, ".nexa/historial.jsonl"), { recursive: true });
    writeFileSync(join(w.dir, "state"), ""); // ni la lista de proyectos
    const r = await w.nexa("task", "run", "13");
    expect(r.code).toBe(0);
    expect(r.out).toContain("✓ ENTREGADO");

    rmSync(join(w.repo, ".nexa/historial.jsonl"), { recursive: true });
    rmSync(join(w.dir, "state"));
    await w.nexa("task", "run", "13");
    writeFileSync(join(w.dir, "prs.json"), "no es json");
    const s = await w.nexa("stats");
    expect(s.code).toBe(0);
    expect(s.out).toContain("No pude consultar los PRs");
    expect((await w.nexa("stats", "--sin-red")).out).not.toContain("No pude consultar");
    expect((await w.nexa("stats", "--dias", "ayer")).code).toBe(1);
  }, T);
});
