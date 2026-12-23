// La forja: donde viven los issues y los PRs de un proyecto (GitHub o GitLab, también GitLab propio).
// Un proyecto, una forja: el issue y el PR van al mismo lugar, y el número del task es el del issue.
//
// nexa habla con cada forja por su CLI oficial (gh, glab), sin terminal (argumentos separados), y
// nunca guarda tokens: la sesión es la de la CLI.

export type ForgeKind = "github" | "gitlab";

export interface ForgePr {
  number: number; // en GitLab, el iid del MR (el que se ve en la página: !12)
  state: "OPEN" | "MERGED" | "CLOSED";
  branch: string;
  headSha: string; // el último commit del PR
  url: string;
  base?: string; // a qué rama va; solo en taskPrs y pullRequest
}

export interface PrDates {
  number: number;
  state: ForgePr["state"];
  createdAt: string;
  mergedAt: string | null;
}

export interface Forge {
  kind: ForgeKind;
  name: string; // "GitHub" / "GitLab", para los mensajes
  pr: string; // "PR" / "MR": como le dice cada forja
  repoUrl(): string; // la página del proyecto; lanza un error que explica cómo arreglarlo
  fileUrl(repoUrl: string, branch: string, file: string): string; // un archivo en una rama
  createIssue(title: string, body: string): { number: number; url: string };
  editIssue(number: number, change: { title?: string; body: string }): void;
  issueClosed(number: number): boolean | null; // null: no se pudo saber
  issueBody(number: number): string | null; // el texto del issue; null: no se pudo leer
  prs(branches: string[]): ForgePr[]; // los PRs de esas ramas, en cualquier estado
  taskPrs(task: number): ForgePr[]; // los PRs de un task por su número, aunque su rama ya no exista
  pullRequest(number: number): ForgePr; // uno por su número; lanza si no existe o no se pudo leer
  prDates(numbers: number[]): PrDates[]; // cuándo se abrieron y se unieron esos PRs
  updatePr(number: number, title: string, body: string): void;
  createPr(base: string, branch: string, title: string, body: string): string; // la URL del PR
  // Sube una imagen para usarla en el PR y devuelve su dirección; null: esta forja no permite subirlas por API.
  uploadImage(path: string): string | null;
  closeIssueHint(number: number): string; // el comando para cerrar un issue a mano
}

// Corre la CLI de la forja: argumentos separados y, si hace falta, texto por la entrada estándar.
export type Cli = (args: string[], input?: string) => string;
