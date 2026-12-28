// Run from backend with ./node_modules/.bin/ts-node balance/check.ts [exported preset.json]
import { readFileSync } from "node:fs";
import { validate, materialize, mines } from "../src/config/balance";
import { allStyles, simulate } from "../src/modules/balance/simulate";
import { classes, type Scenario } from "../src/modules/balance/scenarios";
import { curves } from "../src/modules/balance/curves";

const preset = validate(
  JSON.parse(readFileSync(process.argv[2] ?? "src/config/balance/active.json", "utf8")),
);
const base: Scenario = {
  preset,
  activity: "Active",
  strategy: "Balanced",
  playerClass: "Harvester",
};
const seeds = [
  42, 7, 24477294, 66656666, 3234526, 591144231, 13161317, 270883887, 13371337, 1747711337,
  20171017, 52133566, 876543, 89347422, 412346802, 2147483647,
];
const ruleSet = materialize(preset);
console.log(preset.name, preset.base, curves(ruleSet).warnings);
const rows = classes.flatMap((playerClass) =>
  seeds.flatMap((seed) =>
    allStyles({ ...base, playerClass }, 504, seed).map((row) => ({ ...row, playerClass, seed })),
  ),
);
type Row = (typeof rows)[number];
function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const lo = sorted[Math.floor(index)],
    hi = sorted[Math.ceil(index)];
  return lo === hi ? lo : lo + (hi - lo) * (index % 1);
}
function range(group: Row[], key: string, unit: number) {
  const seconds = group.map((r) => r.milestones[key] ?? Infinity);
  return [0.1, 0.5, 0.9]
    .map((p) => {
      const value = percentile(seconds, p);
      return Number.isFinite(value) ? (value / unit).toFixed(1) : "—";
    })
    .join(" / ");
}
const ready = "Expansion ready";
const matching = (key: string, limit: number) =>
  rows.filter((r) => r.milestones[key] <= limit).length;
console.log(
  "Runs",
  rows.length,
  "research by 10m",
  matching("First research", 600),
  "ready by 24h",
  matching(ready, 86400),
  "ready by 7d",
  matching(ready, 604800),
);
console.log("Percentiles 10 / 50 / 90. Missing milestones count as unreached.");
const balanced = rows.filter((r) => r.strategy === "Balanced");
console.table(
  [...new Set(rows.map((r) => r.activity))].map((activity) => {
    const group = balanced.filter((r) => r.activity === activity);
    return {
      activity,
      "ready (h)": range(group, ready, 3600),
      "mines 10 (d)": range(group, "All mines 10", 86400),
      "mines 20 (d)": range(group, "All mines 20", 86400),
    };
  }),
);
console.table(
  [...new Set(rows.map((r) => r.strategy))].map((strategy) => {
    const group = rows.filter((r) => r.activity === "Active" && r.strategy === strategy);
    return {
      strategy,
      "first Miner (min)": range(group, "First Miner", 60),
      "first research (min)": range(group, "First research", 60),
      "ready (h)": range(group, ready, 3600),
    };
  }),
);
const example = simulate(base, 2160, 42);
console.log("Active, Balanced, Harvester, seed 42. Milestones in seconds", example.milestones);
console.table(
  example.history
    .filter((h) => [6, 24, 72, 168, 720, 2160].includes(h.t / 3600))
    .map((h: Record<string, number>) => ({
      hours: h.t / 3600,
      mines: mines.map((k) => h[k]).join("/"),
      perHour: h.hourly,
      ships: h.ships,
      earned: h.earned,
      spent: h.spentFlux,
      overflow: h.wasted,
    })),
);
