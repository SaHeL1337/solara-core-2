import { gameConfig, validate, type Snapshot } from "../../config/balance";

export const strategies = {
  Balanced: "Alternate mine upgrades, a mixed fleet and infrastructure.",
  Economic: "Prioritize all three mines and production research with a lean fleet.",
  Miner: "Rush the yard, Miners, excavation research and Excavators.",
  Raider: "Build a Fighter wing early and raid profitable outposts.",
  Turtle: "Prioritize planetary defense, shields and defensive ships.",
  Expansionist: "Rush Shipyard 3 and reserve resources for a Colony Ship and license.",
};
export const visits = { Casual: 3, Active: 6, Dedicated: 16, Optimizer: 0 };
export const classes = gameConfig.playerClasses;
export const hours = [1, 6, 24, 72, 168, 336, 720, 2160];
export type Scenario = {
  stage?: number;
  rivals?: number;
  preset: Snapshot;
  strategy: keyof typeof strategies;
  activity: keyof typeof visits;
  playerClass: string;
};
export type Experiment = { runs: Scenario[]; hours: number; seed: number; styles?: boolean };
export function parse(input: Experiment): Experiment {
  if (
    !hours.includes(input?.hours) ||
    !Number.isSafeInteger(input?.seed) ||
    input.seed < 0 ||
    input.seed > 2147483647 ||
    !Array.isArray(input?.runs) ||
    input.runs.length < 1 ||
    input.runs.length > 2
  )
    throw new Error(
      "Choose one or two runs, a valid duration and a whole seed from 0 to 2147483647.",
    );
  const runs = input.runs.map((r) => {
    if (
      !r ||
      ![0, 1, 2, 3, 4].includes(r.stage ?? 0) ||
      ![0, 1, 2, 3].includes(r.rivals ?? 0) ||
      !classes.includes(r.playerClass) ||
      !Object.keys(strategies).includes(r.strategy) ||
      !Object.keys(visits).includes(r.activity)
    )
      throw new Error("Unknown play style.");
    return {
      stage: r.stage ?? 0,
      rivals: r.rivals ?? 0,
      strategy: r.strategy,
      activity: r.activity,
      playerClass: r.playerClass,
      preset: validate(r.preset),
    };
  });
  if (input.styles === true && runs.length !== 1)
    throw new Error("Choose one economy for all play styles.");
  return { runs, hours: input.hours, seed: input.seed, styles: input.styles === true };
}

// Ordered targets. The simulator inserts storage and housing as needed and skips
// completed levels, class-restricted research and locked buildings.
export function plan(strategy: Scenario["strategy"]) {
  const economy = strategy === "Economic",
    miner = strategy === "Miner",
    rush = strategy === "Expansionist",
    turtle = strategy === "Turtle",
    attack = strategy === "Raider";
  const goals: { type: string; level: number }[] = [];
  const target = (type: string, level: number) => goals.push({ type, level });
  for (let i = 1; i <= 40; i++) {
    if (i === 1 && (miner || attack || rush)) target("SHIPYARD", 1);
    for (const k of ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"]) target(k, i);
    if (i >= (economy ? 4 : 2))
      target(
        "SHIPYARD",
        rush ? Math.max(3, Math.floor(i / 2)) : miner || attack ? i : Math.ceil(i / 2),
      );
    if (i >= (rush ? 2 : 3)) target("TRADING_HUB", Math.ceil(i / 4));
    if (i >= 3) target("STORAGE", Math.floor(i / 3));
    if (i >= 2 && turtle) target("PLANETARY_DEFENSE", i - 1);
    if (i >= 4) target("SHIELD_GENERATOR", turtle ? i - 3 : Math.floor(i / 6));
    if (i >= 5) target("GOVERNMENT_BUILDING", Math.floor(i / 5));
    if (i >= 6 && !turtle) target("PLANETARY_DEFENSE", Math.floor(i / 6));
  }
  const mining = ["EXCAVATION", "COMPRESSION", "ANALYSIS", "DEEP_MINING"];
  const production = ["PRODUCTION_2", "HARVESTER_PROD"];
  const tech = [
    "PRODUCTION_1",
    "PROSPECTING",
    ...(miner ? mining : production),
    ...(attack ? ["COMMANDER_ATTACK_1"] : turtle ? ["BASTION_SHIELD_1"] : []),
    ...(miner ? production : mining),
  ];
  function fleet(stage: number): [string, number][] {
    const orders: [string, number][] = [];
    if (stage >= (rush ? 2 : economy ? 14 : 8)) orders.push(["COLONY_SHIP", 1]);
    if (attack)
      orders.push(
        ["FIGHTER", Math.max(4 * stage, Math.floor((stage * stage) / 2))],
        ["BATTLESHIP", Math.floor(stage / 3)],
      );
    if (turtle) orders.push(["SENTINEL", 3 * stage], ["BULWARK", Math.floor(stage / 3)]);
    if (miner) orders.push(["EXCAVATOR", Math.floor(stage / 2)]);
    orders.push(
      ["MINER", economy ? Math.floor(stage / 4) : miner ? 5 * stage : stage],
      ["FIGHTER", Math.floor(stage / (economy ? 5 : 2))],
      ["SCANNER", Math.floor(stage / 3)],
      ["SENTINEL", Math.floor(stage / 4)],
    );
    return orders;
  }
  return { goals, tech, fleet };
}
