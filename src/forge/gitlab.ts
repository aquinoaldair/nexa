// GitLab (gitlab.com o uno propio), con la API REST a través de `glab api`.
//
// El host y la ruta del proyecto salen del remoto origin, no de lo que glab adivine: así un GitLab
// propio (vcs.empresa.com) funciona igual que gitlab.com. La sesión es la de glab
// (`glab auth login --hostname <host>`).

import { NexaError } from "../errors.js";
import type { Remote } from "./remote.js";
import type { Cli, Forge, ForgePr } from "./types.js";

interface GitlabMr {
  iid: number;
  state: "opened" | "merged" | "closed" | "locked";
  source_branch: string;
  target_branch?: string;
  sha: string;
  web_url: string;
}

const MR_STATE: Record<GitlabMr["state"], ForgePr["state"]> = {
  opened: "OPEN",
  locked: "OPEN", // un MR "locked" se está uniendo: todavía no terminó
  merged: "MERGED",
  closed: "CLOSED",
};

const toPr = (mr: GitlabMr): ForgePr => ({
  number: mr.iid,
  state: MR_STATE[mr.state] ?? "CLOSED",
  branch: mr.source_branch,
  headSha: mr.sha,
  url: mr.web_url,
  base: mr.target_branch,
});

export function gitlab(glab: Cli, remote: Remote): Forge {
  const project = `projects/${encodeURIComponent(remote.path)}`;
  const api = (method: string, endpoint: string, body?: object) =>
    glab(
      ["api", "--hostname", remote.host, "-X", method, `${project}${endpoint}`, ...(body ? ["--input", "-"] : [])],
      body ? JSON.stringify(body) : undefined,
    );
  const json = <T>(text: string) => JSON.parse(text) as T;

  return {
    kind: "gitlab",
    name: "GitLab",
    pr: "MR",
    repoUrl() {
      try {
        return json<{ web_url: string }>(api("GET", "")).web_url;
      } catch (e) {
        throw new NexaError(
          `No pude leer el proyecto ${remote.path} en ${remote.host}. ¿glab tiene sesión ahí? ` +
            `Revisa con: glab auth status --hostname ${remote.host}\n  ${(e as Error).message}`,
        );
      }
    },
    fileUrl: (repoUrl, branch, file) => `${repoUrl}/-/blob/${branch}/${file}`,
    createIssue(title, body) {
      const issue = json<{ iid: number; web_url: string }>(api("POST", "/issues", { title, description: body }));
      return { number: issue.iid, url: issue.web_url };
    },
    editIssue(number, { title, body }) {
      api("PUT", `/issues/${number}`, { ...(title ? { title } : {}), description: body });
    },
    issueClosed(number) {
      try {
        return json<{ state: string }>(api("GET", `/issues/${number}`)).state === "closed";
      } catch {
        return null;
      }
    },
    issueBody(number) {
      try {
        return json<{ description: string | null }>(api("GET", `/issues/${number}`)).description ?? "";
      } catch {
        return null;
      }
    },
    prs(branches) {
      return branches.flatMap((branch) =>
        json<GitlabMr[]>(api("GET", `/merge_requests?state=all&per_page=100&source_branch=${encodeURIComponent(branch)}`)).map((mr) => ({
          number: mr.iid,
          state: MR_STATE[mr.state] ?? "CLOSED",
          branch: mr.source_branch,
          headSha: mr.sha,
          url: mr.web_url,
        })),
      );
    },
    taskPrs(task) {
      // Los relacionados con el issue incluyen los que solo lo mencionan: cuentan los de la rama del task.
      const related = json<GitlabMr[]>(api("GET", `/issues/${task}/related_merge_requests?per_page=100`));
      return related.filter((mr) => mr.source_branch.startsWith(`task/${task}-`)).map(toPr);
    },
    pullRequest: (number) => toPr(json<GitlabMr>(api("GET", `/merge_requests/${number}`))),
    prDates(numbers) {
      const pages: number[][] = [];
      for (let i = 0; i < numbers.length; i += 100) pages.push(numbers.slice(i, i + 100));
      return pages.flatMap((page) =>
        json<(GitlabMr & { created_at: string; merged_at: string | null })[]>(
          api("GET", `/merge_requests?state=all&per_page=100${page.map((n) => `&iids%5B%5D=${n}`).join("")}`),
        ).map((mr) => ({ number: mr.iid, state: MR_STATE[mr.state] ?? "CLOSED", createdAt: mr.created_at, mergedAt: mr.merged_at })),
      );
    },
    updatePr(number, title, body) {
      api("PUT", `/merge_requests/${number}`, { title, description: body });
    },
    createPr(base, branch, title, body) {
      const mr = json<{ web_url: string }>(
        api("POST", "/merge_requests", { source_branch: branch, target_branch: base, title, description: body }),
      );
      return mr.web_url;
    },
    uploadImage(path) {
      // Igual que arrastrar la imagen a la descripción en la página: queda en el proyecto y se ve con su sesión.
      const out = glab(["api", "--hostname", remote.host, "-X", "POST", `${project}/uploads`, "--form", `file=@${path}`]);
      const url = json<{ url?: string }>(out).url;
      if (!url) throw new Error("GitLab no devolvió la dirección de la imagen");
      return url;
    },
    closeIssueHint: (number) =>
      `glab api --hostname ${remote.host} -X PUT ${project}/issues/${number} -f state_event=close`,
  };
}
