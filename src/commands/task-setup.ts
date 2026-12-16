// `nexa task setup`: corre commands.setup a mano dentro de la mesa de trabajo de un task.
// Sirve para una mesa creada antes de configurar setup, o para repararla si se rompió.
// (task open y task check ya lo corren solos cuando hace falta.)

import { loadConfig } from "../config/load.js";
import { findRepoRoot } from "../config/paths.js";
import { NexaError } from "../errors.js";
import { run } from "../exec.js";
import { parseTaskBranch } from "../tasks/checks.js";
import { runSetup } from "../tasks/setup.js";

export function runTaskSetup(): void {
  const root = findRepoRoot();
  if (!root) throw new NexaError("No estás dentro de un repo git. Corre esto dentro de la mesa de trabajo de un task.");
  const branch = run("git", ["branch", "--show-current"], { cwd: root });
  const task = parseTaskBranch(branch);
  if (!task) throw new NexaError(`La rama "${branch}" no es task/<n>-<nombre>. Entra a la mesa de trabajo del task.`);

  const config = loadConfig(root);
  const cmd = config.commands.setup;
  if (!cmd) {
    throw new NexaError(
      'No hay commands.setup en .nexa.yml. Agrégalo, por ejemplo:\n  commands:\n    setup: "npm ci"',
    );
  }

  console.log(`Preparando la mesa del task #${task.number}: ${cmd}`);
  const r = runSetup(root, cmd, config.docker);
  if (r.ok) {
    console.log(`✓ Mesa lista (${r.detail})`);
  } else {
    console.log(`✗ ${r.detail}`);
    process.exitCode = 1;
  }
}
