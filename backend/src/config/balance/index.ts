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
const original = {
  game,
  buildings: sourceBuildings,
  ships: sourceShips,
  tech: sourceTech,
  rules: sourceRules,
};
const fieldRules = {
  wildChance: 50,
  rareScale: 100,
  respawnScale: 1,
  beltSize: 180,
  beltMinutes: 240,
  beltRest: 480,
};
const travelSource = { ...original, rules: { ...sourceRules, ...fieldRules } };
const constructionSource = { ...travelSource, rules: { ...travelSource.rules, queueResearch: 0 } };
const v6Source = { ...constructionSource, rules: { ...constructionSource.rules, basicQueue: 0 } };
const queueProjects = ["QUEUE_1", "QUEUE_2", "QUEUE_3"] as const;
const queueTech = Object.fromEntries(
  queueProjects.map((id, i) => [
    id,
    {
      name: "Construction Queue " + ["I", "II", "III"][i],
      description: "Reserve another upgrade while construction is running.",
      benefits:
        i === 0
          ? "Queue one upgrade behind the active build on every planet."
          : `Queue up to ${i + 1} upgrades behind the active build on every planet.`,
      requirements: i === 0 ? [] : [queueProjects[i - 1]],
      classes: [],
      icon: "Settings",
      costFlux: [1, 5, 12][i],
      buildTimeInSeconds: [30, 600, 1800][i],
    },
  ]),
);
const source = {
  ...v6Source,
  rules: { ...v6Source.rules, independentQueue: 0 },
};
type Technology = (typeof sourceTech)[keyof typeof sourceTech] | (typeof queueTech)[string];
export type Rules = Omit<typeof source, "tech" | "rules"> & {
  tech: Record<string, Technology>;
  rules: Omit<typeof source.rules, "riftProtectionHours"> & {
    attackProtectionHours: number;
    governmentPercent: number;
  };
};
export type Values = Record<string, number>;
export type Snapshot = { schema: number; base: string; name: string; values: Values };
export const schema = 1;
type Field = {
  key: string;
  group: string;
  label: string;
  min: number;
  max: number;
  step: number | "any";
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
  step: Field["step"] = 1,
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
add(
  "Economy",
  "mine.cost",
  "Base mine cost before material mix",
  parseFloat(mine.cost.titanium),
  1,
  1000,
);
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
add("Pacing", "queue", "Starting construction slots (including active)", game.maxBuildQueue, 1, 10);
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
// Each catalog extends the previous one. Import only the fields published
// with that fingerprint and use neutral defaults for later settings.
const catalogs = new Map<string, number>();
function registerCatalog(source: typeof original) {
  const defaults = Object.fromEntries(fields.map((f) => [f.key, f.value]));
  const digest = createHash("sha256")
    .update(JSON.stringify({ source, defaults }))
    .digest("hex")
    .slice(0, 12);
  catalogs.set(digest, fields.length);
  return digest;
}
registerCatalog(original);
// Exact flight times can require repeating fractions (e.g. 1/75 ly/s).
// Preserve the speed units and bounds of previously saved snapshots.
for (const [k, s] of Object.entries(sourceShips))
  add(
    "Flight speeds",
    "speed." + k,
    s.name + " · ly / second",
    s.distancePerSecond,
    0.001,
    20,
    "any",
  );
add(
  "Asteroid supply",
  "settledFields",
  "Average fields per settled system (one owner)",
  game.asteroidsPerPlayer,
  1,
  6,
  0.1,
);
add(
  "Asteroid supply",
  "wildChance",
  "Chance per wild slot (5 per system, %)",
  fieldRules.wildChance,
  0,
  100,
);
add(
  "Asteroid supply",
  "rareScale",
  "Rich grade odds (% of original)",
  fieldRules.rareScale,
  0,
  100,
);
add(
  "Asteroid supply",
  "respawnScale",
  "Ordinary field cooldown ×",
  fieldRules.respawnScale,
  0.5,
  30,
  0.5,
);
add("Asteroid supply", "beltSize", "Belt size × common field", fieldRules.beltSize, 1, 250);
add("Asteroid supply", "beltMinutes", "Belt lifetime (minutes)", fieldRules.beltMinutes, 15, 1440);
add("Asteroid supply", "beltRest", "Belt cooldown (minutes)", fieldRules.beltRest, 60, 4320);
registerCatalog(travelSource);
add("Pacing", "openingSeconds", "Early construction base seconds (0 disables)", 0, 0, 60);
add("Pacing", "queueResearch", "Extra slot per construction research (0 or 1)", 0, 0, 1);
registerCatalog(constructionSource);
// A material's percentage scales its normal curve, including late storage
// caps. Leave absent ingredients absent and preserve older prices at 100%.
for (const [type, building] of Object.entries(sourceBuildings)) {
  for (const material of materials) {
    const formula = (building.cost as Record<string, string>)[material];
    if (!formula || formula === "0") continue;
    add(
      "Material mix",
      `mix.${type}.${material}`,
      `${building.name} · ${material} (%)`,
      100,
      1,
      300,
    );
  }
}
registerCatalog(constructionSource);
add("Pacing", "basicQueue", "Basic Production adds one waiting slot (0 or 1)", 0, 0, 1);
registerCatalog(v6Source);
add("Pacing", "independentQueue", "Dedicated queue research (overrides legacy unlocks)", 0, 0, 1);
for (const [k, t] of Object.entries(queueTech)) {
  add("Research cost", "flux." + k, t.name + " · Flux", t.costFlux, 1, 100000);
  add("Research time", "lab." + k, t.name + " · seconds", t.buildTimeInSeconds, 1, 604800);
}
add(
  "Economy",
  "storageGrowth",
  "Storage capacity growth per level (%, 0 uses legacy curve)",
  0,
  0,
  28,
);
add(
  "Economy",
  "infrastructureGrowth",
  "Non-mine cost growth (%, excluding housing, 0 uses legacy curve)",
  0,
  0,
  32,
);
add("Economy", "housingGrowth", "Housing cost growth (%, 0 uses legacy curve)", 0, 0, 24);
const v7Source = { ...source, tech: { ...sourceTech, ...queueTech } };
registerCatalog(v7Source);
const freightTech = {
  name: "High-Speed Freight",
  description: "Upgrade civilian drives across the empire.",
  benefits:
    "Double flight speed for transfers, automatic freight and market convoys. Handling still takes 30 seconds per leg.",
  costFlux: 180,
  buildTimeInSeconds: 21600,
  requirements: ["AUTO_FREIGHT"],
  classes: [],
  icon: "Settings",
};
// A zero cost keeps older research trees intact on replay.
add("Research cost", "flux.FAST_FREIGHT", "High-Speed Freight · Flux (0 disables)", 0, 0, 100000);
add(
  "Research time",
  "lab.FAST_FREIGHT",
  "High-Speed Freight · seconds",
  freightTech.buildTimeInSeconds,
  1,
  604800,
);
const freightSource = { ...source, tech: { ...v7Source.tech, FAST_FREIGHT: freightTech } };
registerCatalog(freightSource);
add("Scoring", "resourcesPerPoint", "Materials per point", sourceRules.resourcesPerPoint, 1, 1000000);
registerCatalog(freightSource);
add("Starting stock", "baseStorage", "Initial storage per material", sourceRules.baseStorage, 1, 100000000);
registerCatalog(freightSource);
add("Pacing", "finalBuildHours", "Final building level · base hours (0 disables)", 0, 0, 168);
add("Pacing", "governmentPercent", "Build time saved per Government level (%)", 0, 0, 2, 0.1);
registerCatalog(freightSource);
// Keep old presets importable. All presets share the combat rules on this server.
const combatShips = structuredClone(sourceShips);
Object.assign(combatShips.FIGHTER, {
  capacity: 150,
  description: "Fast raider. Carries the most loot per crew member. Bulwarks can stop it.",
});
Object.assign(combatShips.SENTINEL, {
  defVsFighter: 50, defVsBattleship: 90,
  description: "Garrison fighter. Strong against heavy weapons and effective against raiders behind Planetary Defense.",
});
Object.assign(combatShips.BATTLESHIP, {
  defVsBattleship: 32,
  description: "Commander assault ship. Heavy guns break Bulwark lines but struggle against Sentinels.",
});
Object.assign(combatShips.BULWARK, {
  offense: 45, defVsFighter: 225, defVsBattleship: 90,
  description: "Bastion interceptor. Stops light raids. Pair with Sentinels to cover heavy attacks.",
});
Object.assign(combatShips.DREADNOUGHT, {
  defVsFighter: 330, defVsBattleship: 330,
  description: "Bastion heavy escort. Covers both attack types and can join a counterattack.",
});
const combatSource = { ...freightSource, ships: combatShips };
registerCatalog(combatSource);
for (const type of ["TITANIUM_MINE", "STORAGE", "GOVERNMENT_BUILDING", "SHIPYARD", "TRADING_HUB"] as const)
  add(
    "Material mix",
    "isotopeShift." + type,
    sourceBuildings[type].name + " · titanium replaced by isotope at levels 11–20 (final %)",
    0, 0, 50, 0.5,
  );
export const defaults = Object.fromEntries(fields.map((f) => [f.key, f.value]));
export const base = registerCatalog(combatSource);
export function snapshot(name: string, changes: Values = {}): Snapshot {
  return validate({ schema, base, name, values: { ...defaults, ...changes } });
}
export function validate(data: unknown): Snapshot {
  const s = data as Snapshot;
  const fieldCount = catalogs.get(s?.base);
  if (s?.schema !== schema || !fieldCount)
    throw new Error("Rules version differs. Choose a compatible preset.");
  if (typeof s.name !== "string" || !s.name.trim() || s.name.length > 48)
    throw new Error("Enter a preset name up to 48 characters.");
  if (!s.values || typeof s.values !== "object" || Object.keys(s.values).length !== fieldCount)
    throw new Error("Incomplete or unknown settings.");
  const values: Values = { ...defaults };
  for (const f of fields.slice(0, fieldCount)) {
    const n = s.values[f.key];
    if (
      !Number.isFinite(n) ||
      n < f.min ||
      n > f.max ||
      (f.step !== "any" && Math.abs(n / f.step - Math.round(n / f.step)) > 1e-6)
    )
      throw new Error(
        f.label +
          " must be between " +
          f.min +
          " and " +
          f.max +
          (f.step === "any" ? "." : " in steps of " + f.step + "."),
      );
    values[f.key] = n;
    if (f.key.startsWith("speed.")) {
      // JSON database round-trips can trim the last digit of 1/75. Restore
      // whole-second reference trips before the game rounds arrival times up.
      const seconds = 12 / n;
      if (Math.abs(seconds - Math.round(seconds)) < 1e-9) values[f.key] = 12 / Math.round(seconds);
    }
  }
  if (values.startingCrew > values.startingCapacity)
    throw new Error("Free population exceeds housing.");
  for (const key of mines) {
    const max = sourceBuildings[key].maxLevel;
    const shifted = values[`mix.${key}.titanium`] * (values["isotopeShift." + key] ?? 0) / 100;
    const largest = Math.max(
      values[`mix.${key}.titanium`],
      values[`mix.${key}.silicate`],
      values[`mix.${key}.isotope`] + shifted,
    ) / 100;
    if (
      values["mine.cost"] *
        largest *
        values["price." + key] *
        values["mine.costGrowth"] ** (max - 1) >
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
const frontierProjects = [
  [
    "PROSPECTING",
    "Prospecting",
    1,
    45,
    "",
    "Trace unidentified signals with a single Scanner.",
    "Decode signals with one Scanner and unlock 45-minute black hole expeditions.",
  ],
  [
    "CARGO_RACKS",
    "Cargo Racks",
    2,
    90,
    "PROSPECTING",
    "Refit Miner holds with modular racks.",
    "+10% Miner capacity. Stacks with Compression.",
  ],
  [
    "SALVAGE",
    "Salvage",
    2,
    120,
    "PROSPECTING",
    "Recover intact components from wrecks.",
    "+50% extraction speed at shipwrecks for Miners and Excavators.",
  ],
  [
    "ASSEMBLY",
    "Assembly Lines",
    2,
    120,
    "PRODUCTION_1",
    "Weld hull sections in parallel.",
    "New ship orders take 10% less time on every planet.",
  ],
  [
    "INDUSTRIAL",
    "Industrial Engineering",
    3,
    180,
    "PRODUCTION_1",
    "Prefabricate building modules on site.",
    "New upgrades take 10% less time after Government savings.",
  ],
] as const;
export function materialize(input: Snapshot): Rules {
  const v = validate(input).values;
  const copy = structuredClone({ ...source, ships: combatShips });
  // The retired rift-only duration remains in the source fingerprint for saved presets.
  const { riftProtectionHours: _obsolete, ...settings } = copy.rules;
  const r: Rules = {
    ...copy,
    rules: { ...settings, attackProtectionHours: 48, governmentPercent: v.governmentPercent },
  };
  Object.assign(r.tech.PRODUCTION_1, {
    productionPercent: 3, description: "Improve extraction at every mine.",
    benefits: "Permanent +3% to all resource production.",
  });
  for (const [id,name,costFlux,seconds,parent,description,benefits] of frontierProjects)
    r.tech[id] = { name, costFlux, buildTimeInSeconds: seconds, requirements: parent ? [parent] : [], classes: [], description, benefits, icon: "Settings" };
  r.tech.PLANNING.description = "Plan the development of your colonies from one Empire view.";
  r.tech.PLANNING.benefits = "Unlock Empire, tags and templates. See the next upgrade in Buildings or fill open slots in one order.";
  r.tech.ANALYSIS.benefits = "Gain 50% more progress toward Flux discoveries. Run a second black hole expedition.";
  r.tech.DEEP_MINING.benefits = "Unlock the Deep Space Excavator at Shipyard level 5 and two-hour deep dives at black holes.";
  r.tech.LOGISTICS.benefits = "Coordinate independent military fleets to arrive together. Run one additional black hole expedition.";
  if (fields.every((f) => v[f.key] === f.value)) return r;
  r.game.asteroidsPerPlayer = v.settledFields;
  for (const key of Object.keys(fieldRules) as (keyof typeof fieldRules)[]) r.rules[key] = v[key];
  r.rules.independentQueue = v.independentQueue;
  if (v["flux.FAST_FREIGHT"]) r.tech.FAST_FREIGHT = structuredClone(freightTech);
  if (v.independentQueue) Object.assign(r.tech, structuredClone(queueTech));
  r.rules.basicQueue = v.independentQueue ? 0 : v.basicQueue;
  if (r.rules.basicQueue) {
    r.tech.PRODUCTION_1.description = "Prepare the next upgrade while construction is running.";
    r.tech.PRODUCTION_1.benefits =
      "One extra waiting slot per planet and +3% to all resource production.";
  }
  r.rules.queueResearch = v.independentQueue ? 0 : v.queueResearch;
  if (r.rules.queueResearch) {
    r.tech.PLANNING.benefits =
      "One more waiting slot per planet. Fill all open slots from a template.";
    r.tech.AUTO_BUILD.benefits =
      "One more waiting slot per planet. Assigned templates can keep building offline.";
  }
  const setup = r.game.newPlayerSetup;
  for (const k of [...materials, "flux"] as const) setup[k] = v["start." + k];
  for (const k of [
    "startingCrew",
    "startingCapacity",
    "resourcesPerPoint",
    "baseStorage",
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
    const growth = k === "HOUSING_BLOCK" ? v.housingGrowth : v.infrastructureGrowth;
    const cost = b.cost as Record<string, string>;
    for (const key of materials) {
      if (!cost[key] || cost[key] === "0") continue;
      if (mine) cost[key] = v["mine.cost"] + " * " + v["mine.costGrowth"] + " ^ (level - 1)";
      else if (growth) {
        // Keep the original ingredient at level one, replacing the old capped cost curve.
        const first = parseFloat(cost[key].replace("Math.min(", ""));
        cost[key] = `${first} * ${(100 + growth) / 100} ^ (level - 1)`;
      }
      if (v["price." + k] !== 1) cost[key] = "(" + cost[key] + ") * " + v["price." + k];
      const percent = v[`mix.${k}.${key}`];
      if (percent !== 100) cost[key] = `(${cost[key]}) * ${percent} / 100`;
    }
    const shift = v["isotopeShift." + k];
    if (shift) {
      // Move whole units after rounding so every upgrade keeps its point value.
      const titanium = `Math.floor(${cost.titanium})`;
      const transfer = `Math.floor(${titanium} * ${shift} * Math.min(10, Math.max(0, level - 10)) / 1000)`;
      cost.titanium = `${titanium} - ${transfer}`;
      cost.isotope = `Math.floor(${cost.isotope ?? "0"}) + ${transfer}`;
    }
    // With a 10-second opening, cap levels 1–5 at 10/20/30/45/60s.
    // The cap rises faster after 5, gradually restoring each normal timer.
    const normal = v["time." + k] + " * level";
    const opening =
      v.openingSeconds + " * (level + Math.max(0, level - 3) / 2 + Math.max(0, level - 5) ** 2)";
    let seconds = v.openingSeconds ? `Math.min(${normal}, ${opening})` : normal;
    if (v.finalBuildHours && b.maxLevel > 10) {
      // Blend the old timer into the target over each building's own remaining
      // levels. x^5 (5 - 4x) starts flat and slows down near the last upgrade.
      const x = `Math.min(1, Math.max(0, (level - 10) / ${b.maxLevel - 10}))`;
      const weight = `(${x} ** 5 * (5 - 4 * ${x}))`;
      seconds = `(${seconds} + Math.max(0, ${v.finalBuildHours * 3600} - ${seconds}) * ${weight})`;
    }
    b.buildTimeInSeconds = `Math.max(1, ${seconds} / ${v.buildSpeed})`;
  }
  r.buildings.HOUSING_BLOCK.production = v.housing + " * level";
  if (v.storageGrowth) {
    // Keep the upgrade curve independent of starting space so a smaller
    // opening depot still supports late-game prices and existing planets.
    r.buildings.STORAGE.production = `100 * Math.round(${sourceRules.baseStorage / 100} * (${(100 + v.storageGrowth) / 100} ^ level - 1))`;
  }
  if (v.storageScale !== 1)
    r.buildings.STORAGE.production = "(" + r.buildings.STORAGE.production + ") * " + v.storageScale;
  for (const [k, s] of Object.entries(r.ships)) {
    s.distancePerSecond = v["speed." + k];
    const n = v["fleet." + k];
    if (n) (setup.ships as Values)[k] = n;
    else delete (setup.ships as Values)[k];
    for (const key of [...materials, "population"] as const) s.cost[key] = v[k + "." + key];
    s.buildTimeInSeconds =
      "Math.max(1, " + v[k + ".seconds"] + " * (10 / (9 + shipyardLevel)) / " + v.yardSpeed + ")";
    if (k === "MINER" || k === "EXCAVATOR") s.capacity = v[k + ".capacity"];
  }
  for (const [k, t] of Object.entries(r.tech)) {
    t.costFlux = v["flux." + k] ?? t.costFlux;
    t.buildTimeInSeconds = Math.max(1, Math.floor((v["lab." + k] ?? t.buildTimeInSeconds) / v.researchSpeed));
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
export const { trading, licensePrices } = gameConfig;

const constructionResearch = ["PRODUCTION_1", "PLANNING", "AUTO_BUILD"] as const;
export function constructionQueue(completed: readonly string[], balance = live) {
  const upgrades: readonly string[] = balance.rules.independentQueue
    ? queueProjects
    : constructionResearch.filter((id) =>
        id === "PRODUCTION_1" ? balance.rules.basicQueue : balance.rules.queueResearch,
      );
  const unlocked = upgrades.filter((id) => completed.includes(id)).length;
  return {
    maxBuildQueue: balance.game.maxBuildQueue + unlocked,
    nextQueueResearch: upgrades.find((id) => !completed.includes(id)) ?? null,
  };
}
