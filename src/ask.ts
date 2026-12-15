// Preguntas de sí/no en la terminal.

import { createInterface } from "node:readline/promises";
import { NexaError } from "./errors.js";

// defaultYes: qué significa Enter. Sin terminal (por ejemplo, la salida va a otro programa) no se
// puede preguntar: falla con un mensaje, salvo que `yes` diga que la respuesta ya es sí.
export async function confirm(question: string, defaultYes: boolean, opts: { yes?: boolean } = {}): Promise<boolean> {
  if (opts.yes) return true;
  if (!process.stdin.isTTY) throw new NexaError("Necesito confirmación y no hay terminal. Usa --yes si es a propósito.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`${question} ${defaultYes ? "[S/n]" : "[s/N]"} `)).trim();
  rl.close();
  if (!answer) return defaultYes;
  return /^s(i|í)?$/i.test(answer);
}
