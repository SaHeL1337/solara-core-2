import { Worker } from "node:worker_threads";
import { type Experiment } from "./scenarios";

let running = 0;
export async function execute(input: Experiment) {
  if (running >= 2) throw new Error("Two comparisons are running. Try again in a moment.");
  running++;
  try {
    return await new Promise((resolve, reject) => {
      const filename = require.resolve(__filename.endsWith(".ts") ? "./worker.ts" : "./worker.js");
      const worker = new Worker(filename, {
        workerData: input,
        resourceLimits: { maxOldGenerationSizeMb: 96 },
        execArgv: filename.endsWith(".ts") ? ["-r", "ts-node/register/transpile-only"] : [],
      });
      const timeout = setTimeout(() => {
        reject(new Error("Time limit reached. Try a shorter run."));
        void worker.terminate();
      }, input.styles && input.hours > 720 ? 30000 : 10000);
      worker.once("error", reject);
      worker.once("message", resolve);
      worker.once("exit", () => {
        clearTimeout(timeout);
        reject(new Error("Simulation stopped before completion."));
      });
    });
  } finally {
    running--;
  }
}
