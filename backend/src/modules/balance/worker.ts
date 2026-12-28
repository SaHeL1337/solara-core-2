import { parentPort, workerData } from "node:worker_threads";
import { parse } from "./scenarios";
import { simulate, allStyles } from "./simulate";

const { runs, seed, hours, styles } = parse(workerData);
parentPort!.postMessage(
  styles ? allStyles(runs[0], hours, seed) : runs.map((s) => simulate(s, hours, seed)),
);
