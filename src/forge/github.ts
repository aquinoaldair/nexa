// GitHub, con gh. Los comandos son los de siempre de nexa.

import { NexaError } from "../errors.js";
import { issueNumberFromUrl } from "../tasks/names.js";
import type { Cli, Forge, ForgePr, PrDates } from "./types.js";

interface GhPr {
  number: number;
  state: ForgePr["state"];
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  url: string;
}
const GH_PR_FIELDS = "number,state,headRefName,headRefOid,baseRefName,url";
const toPr = (p: GhPr): ForgePr => ({ number: p.number, state: p.state, branch: p.headRefName, headSha: p.headRefOid, url: p.url, base: p.baseRefName });

export function github(gh: Cli): Forge {
  const tryGh = (args: string[], input?: string) => {
    try {
      return gh(args, input);
    } catch {
      return null;
    }
  };
  return {
    kind: "github",
    name: "GitHub",
    pr: "PR",
    repoUrl() {
      const out = tryGh(["repo", "view", "--json", "url", "-q", ".url"]);
      if (!out) throw new NexaError("Este repo no está en GitHub (o gh no tiene acceso). Revisa con: gh auth status");
      return out;
    },
    fileUrl: (repoUrl, branch, file) => `${repoUrl}/blob/${branch}/${file}`,
    createIssue(title, body) {
      const url = gh(["issue", "create", "--title", title, "--body-file", "-"], body);
      return { number: issueNumberFromUrl(url), url };
    },
    editIssue(number, { title, body }) {
      gh(["issue", "edit", String(number), ...(title ? ["--title", title] : []), "--body-file", "-"], body);
    },
    issueClosed(number) {
      const state = tryGh(["issue", "view", String(number), "--json", "state", "-q", ".state"]);
      return state === null ? null : state === "CLOSED";
    },
    issueBody: (number) => tryGh(["issue", "view", String(number), "--json", "body", "-q", ".body"]),
    prs(branches) {
      if (!branches.length) return [];
      const all = JSON.parse(
        gh(["pr", "list", "--state", "all", "--limit", "500", "--json", "number,state,headRefName,headRefOid,url"]),
      ) as { number: number; state: ForgePr["state"]; headRefName: string; headRefOid: string; url: string }[];
      return all
        .filter((p) => branches.includes(p.headRefName))
        .map((p) => ({ number: p.number, state: p.state, branch: p.headRefName, headSha: p.headRefOid, url: p.url }));
    },
    taskPrs(task) {
      const found = JSON.parse(gh(["pr", "list", "--state", "all", "--limit", "500", "--json", GH_PR_FIELDS])) as GhPr[];
      return found.filter((p) => p.headRefName.startsWith(`task/${task}-`)).map(toPr);
    },
    pullRequest: (number) => toPr(JSON.parse(gh(["pr", "view", String(number), "--json", GH_PR_FIELDS])) as GhPr),
    prDates(numbers) {
      if (!numbers.length) return [];
      const all = JSON.parse(gh(["pr", "list", "--state", "all", "--limit", "500", "--json", "number,state,createdAt,mergedAt"])) as PrDates[];
      return all
        .filter((p) => numbers.includes(p.number))
        .map((p) => ({ number: p.number, state: p.state, createdAt: p.createdAt, mergedAt: p.mergedAt || null }));
    },
    updatePr(number, title, body) {
      // Con la API directa y no con `gh pr edit`: algunas versiones de gh fallan al editar
      // porque intentan leer "Projects (classic)", que GitHub ya retiró.
      gh(["api", "-X", "PATCH", `repos/{owner}/{repo}/pulls/${number}`, "--input", "-"], JSON.stringify({ title, body }));
    },
    createPr: (base, branch, title, body) =>
      gh(["pr", "create", "--base", base, "--head", branch, "--title", title, "--body-file", "-"], body),
    // GitHub no tiene API para subir imágenes a un PR: solo se pueden arrastrar en la página.
    uploadImage: () => null,
    closeIssueHint: (number) => `gh issue close ${number} --reason "not planned"`,
  };
}
