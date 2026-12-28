import { createHash } from "node:crypto";
import sourceGame from "../game.json";
import sourceBuildings from "../buildings.json";
import sourceShips from "../ships.json";
import sourceTech from "../techtree.json";
import sourceRules from "./rules.json";
import presetChanges from "./presets.json";
import activeFile from "./active.json";

// Only game rules belong in a balance snapshot. Authentication remains deployment-local.
const { gameAdmins: _admins, ...game } = sourceGame;
const source = {
  game,
  buildings: sourceBuildings,
  ships: sourceShips,
  tech: sourceTech,
  rules: sourceRules,
};
export type Rules = typeof source;
export type Values = Record<string, number>;
export type Snapshot = { schema: number; base: string; name: string; values: Values };
export const schema = 1;
type Field = {
  key: string;
  group: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
};
export const fields: Field[] = [];
function add(
  group: string,
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step = 1,
) {
  fields.push({ key, group, label, value, min, max, step });
}
export const mines = ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"] as const;
const materials = ["titanium", "silicate", "isotope"] as const;
const start = game.newPlayerSetup;
for (const k of [...materials, "flux"] as const)
  add("Starting stock", "start." + k, k, start[k], 0, 100000000);
add("Starting stock", "startingCrew", "Free population", sourceRules.startingCrew, 0, 100000);
add(
  "Starting stock",
  "startingCapacity",
  "Housing capacity",
  sourceRules.startingCapacity,
  1,
  100000,
);
const mine = sourceBuildings.TITANIUM_MINE;
const exponent = (formula: string) => parseFloat(formula.split("*")[1]);
add(
  "Economy",
  "mine.costGrowth",
  "Mine cost multiplier per level",
  exponent(mine.cost.titanium),
  1.01,
  1.5,
  0.01,
);
add(
  "Economy",
  "mine.outputGrowth",
  "Mine output multiplier per level",
  exponent(mine.production),
  1.01,
  1.3,
  0.01,
);
add("Economy", "mine.cost", "Base price per material", parseFloat(mine.cost.titanium), 1, 1000);
for (const k of mines)
  add(
    "Economy",
    "output." + k,
    sourceBuildings[k].name + " base / h",
    Number(sourceBuildings[k].production.split(" ")[0]),
    1,
    40000,
  );
add("Economy", "harvesterPercent", "Harvester bonus (%)", sourceRules.harvesterPercent, 0, 100);
add("Economy", "storageScale", "Storage building multiplier", 1, 0.1, 5, 0.1);
add(
  "Economy",
  "housing",
  "Housing per level",
  parseFloat(sourceBuildings.HOUSING_BLOCK.production),
  10,
  10000,
);
for (const [k, label] of Object.entries({
  buildSpeed: "Construction",
  productionSpeed: "Production",
  yardSpeed: "Shipyard",
  researchSpeed: "Research",
}))
  add("Pacing", k, label + " speed", 1, 0.1, 10, 0.1);
add("Pacing", "queue", "Building queue slots", game.maxBuildQueue, 1, 10);
for (const [k, b] of Object.entries(sourceBuildings)) {
  add("Starting levels", "start." + k, b.name, (start.buildings as Values)[k] ?? 0, 0, b.maxLevel);
  add("Building costs", "price." + k, b.name + " ×", 1, 0.1, 5, 0.05);
  add(
    "Build times",
    "time." + k,
    b.name + " seconds × level",
    parseFloat(b.buildTimeInSeconds),
    1,
    7200,
  );
}
for (const [k, s] of Object.entries(sourceShips)) {
  add("Starting fleet", "fleet." + k, s.name, (start.ships as Values)[k] ?? 0, 0, 100000);
  for (const field of [...materials, "population"] as const)
    add(
      "Ship costs",
      k + "." + field,
      s.name + " · " + field,
      s.cost[field],
      field === "population" ? 1 : 0,
      1000000,
    );
  add(
    "Shipyard",
    k + ".seconds",
    s.name + " · base seconds",
    parseFloat(s.buildTimeInSeconds),
    4,
    100000,
  );
  if (k === "MINER" || k === "EXCAVATOR")
    add("Mining", k + ".capacity", s.name + " hold", s.capacity, 4, 50000, 4);
}
for (const [k, l] of Object.entries({
  minerRate: "Miner ore / min",
  excavatorRate: "Excavator ore / min",
  fieldMinimum: "Minimum common field",
  fieldSpread: "Common field variation",
  discoveryThreshold: "Discovery points per roll",
}) as [keyof typeof sourceRules, string][])
  add(
    "Mining",
    k,
    l,
    Number(sourceRules[k]),
    k === "discoveryThreshold" ? 5000 : 1,
    k.endsWith("Rate") ? 5000 : 100000,
  );
for (const [k, t] of Object.entries(sourceTech)) {
  add("Research cost", "flux." + k, t.name + " · Flux", t.costFlux, 1, 100000);
  add("Research time", "lab." + k, t.name + " · seconds", t.buildTimeInSeconds, 1, 604800);
}
for (const k of materials)
  add("Exchange", "trade." + k, k + " per Flux", game.trading.fluxBaseRatio[k], 1, 1000000);
add("Exchange", "slots", "Flux slots per hub level", game.trading.fluxCapacityPerLevel, 1, 1000);
add(
  "Exchange",
  "cooldown",
  "Slot cooldown (seconds)",
  game.trading.tradeDurationSeconds,
  30,
  86400,
);
for (const [slot, cost] of game.licensePrices)
  add("Licenses", "license." + slot, "Planet " + slot + " · Flux", cost, 1, 10000000);
export const defaults = Object.fromEntries(fields.map((f) => [f.key, f.value]));
export const base = createHash("sha256")
  .update(JSON.stringify({ source, defaults }))
  .digest("hex")
  .slice(0, 12);
export function snapshot(name: string, changes: Values = {}): Snapshot {
  return validate({ schema, base, name, values: { ...defaults, ...changes } });
}
export function validate(data: unknown): Snapshot {
  const s = data as Snapshot;
  if (s?.schema !== schema || s.base !== base)
    throw new Error("Rules version differs. Choose a compatible preset.");
  if (typeof s.name !== "string" || !s.name.trim() || s.name.length > 48)
    throw new Error("Enter a preset name up to 48 characters.");
  if (!s.values || typeof s.values !== "object" || Object.keys(s.values).length !== fields.length)
    throw new Error("Incomplete or unknown settings.");
  const values: Values = {};
  for (const f of fields) {
    const n = s.values[f.key];
    if (
      !Number.isFinite(n) ||
      n < f.min ||
      n > f.max ||
      Math.abs(n / f.step - Math.round(n / f.step)) > 1e-6
    )
      throw new Error(
        f.label + " must be between " + f.min + " and " + f.max + " in steps of " + f.step + ".",
      );
    values[f.key] = n;
  }
  if (values.startingCrew > values.startingCapacity)
    throw new Error("Free population exceeds housing.");
  for (const key of mines) {
    const max = sourceBuildings[key].maxLevel;
    if (
      values["mine.cost"] * values["price." + key] * values["mine.costGrowth"] ** (max - 1) >
        2147483647 ||
      values["output." + key] * values.productionSpeed * values["mine.outputGrowth"] ** max >
        2147483647
    )
      throw new Error("Mine progression exceeds the game’s integer range. Reduce growth or speed.");
  }
  return { schema, base, name: s.name.trim(), values };
}

// Never accept expressions from requests. Only bounded numbers can modify the
// trusted formulas used by the game and by the existing template evaluator.
export function materialize(input: Snapshot): Rules {
  const v = validate(input).values;
  const r = structuredClone(source);
  if (fields.every((f) => v[f.key] === f.value)) return r;
  const setup = r.game.newPlayerSetup;
  for (const k of [...materials, "flux"] as const) setup[k] = v["start." + k];
  for (const k of [
    "startingCrew",
    "startingCapacity",
    "harvesterPercent",
    "minerRate",
    "excavatorRate",
    "fieldMinimum",
    "fieldSpread",
    "discoveryThreshold",
  ] as const)
    r.rules[k] = v[k];
  for (const [k, b] of Object.entries(r.buildings)) {
    const level = v["start." + k];
    if (level) (setup.buildings as Values)[k] = level;
    else delete (setup.buildings as Values)[k];
    const mine = mines.some((m) => m === k);
    if (k === "TITANIUM_MINE" || k === "SILICATE_MINE" || k === "ISOTOPE_COLLECTOR") {
      r.buildings[k].production =
        v["output." + k] + " * " + v.productionSpeed + " * " + v["mine.outputGrowth"] + " ^ level";
    }
    for (const key of materials) {
      const cost = b.cost as Record<string, string>;
      if (!cost[key]) continue;
      if (mine) cost[key] = v["mine.cost"] + " * " + v["mine.costGrowth"] + " ^ (level - 1)";
      if (v["price." + k] !== 1) cost[key] = "(" + cost[key] + ") * " + v["price." + k];
    }
    b.buildTimeInSeconds = "Math.max(1, " + v["time." + k] + " * level / " + v.buildSpeed + ")";
  }
  r.buildings.HOUSING_BLOCK.production = v.housing + " * level";
  if (v.storageScale !== 1)
    r.buildings.STORAGE.production = "(" + r.buildings.STORAGE.production + ") * " + v.storageScale;
  for (const [k, s] of Object.entries(r.ships)) {
    const n = v["fleet." + k];
    if (n) (setup.ships as Values)[k] = n;
    else delete (setup.ships as Values)[k];
    for (const key of [...materials, "population"] as const) s.cost[key] = v[k + "." + key];
    s.buildTimeInSeconds =
      "Math.max(1, " + v[k + ".seconds"] + " * (10 / (9 + shipyardLevel)) / " + v.yardSpeed + ")";
    if (k === "MINER" || k === "EXCAVATOR") s.capacity = v[k + ".capacity"];
  }
  for (const [k, t] of Object.entries(r.tech)) {
    t.costFlux = v["flux." + k];
    t.buildTimeInSeconds = Math.max(1, Math.floor(v["lab." + k] / v.researchSpeed));
  }
  for (const k of materials) r.game.trading.fluxBaseRatio[k] = v["trade." + k];
  r.game.trading.fluxCapacityPerLevel = v.slots;
  r.game.trading.tradeDurationSeconds = v.cooldown;
  r.game.maxBuildQueue = v.queue;
  for (const pair of r.game.licensePrices) pair[1] = v["license." + pair[0]];
  return r;
}
export const development = snapshot("Development");
function readActive(file: { schema: number; name: string; values: Values; base?: string }) {
  if (file.base !== undefined) return validate(file);
  if (file.schema !== schema || Object.keys(file.values).length)
    throw new Error("Expected an exported balance preset.");
  return snapshot(file.name);
}
export const current = readActive(activeFile);
export const live = materialize(current);
export const builtins = [
  development,
  snapshot("Standard", presetChanges.Standard),
  snapshot("Experimental", { ...presetChanges.Standard, ...presetChanges.Experimental }),
  snapshot("Speed", { ...presetChanges.Standard, ...presetChanges.Speed }),
];
export const { buildings, ships, tech, game: gameConfig, rules } = live;
export const { trading, maxBuildQueue, licensePrices } = gameConfig;
