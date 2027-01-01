import { buildings, defaults, rules, ships } from "../../config/balance";
import { baseStorage, getBuildingConfig } from "../buildings/buildings.config.service";

type Building = keyof typeof buildings;
export const outpostFleet = { MINER: 5, FIGHTER: 2 };
export const industryFleet = { MINER: 20, FIGHTER: 5, SCANNER: 2 };
const producers: Building[] = ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"];

// One entry is one target level. Use the same editable format as player plans.
function buildPlan(
  mode: "outpost" | "industrial" | "legacy",
  initialStorage = baseStorage,
  checkCapacity = true,
) {
  let storage = initialStorage,
    free = mode === "legacy" ? 0 : rules.startingCrew;
  const steps: Building[] = [];
  const levels = new Map<Building, number>();
  function raise(type: Building, target: number) {
    for (
      let level = (levels.get(type) ?? 0) + 1;
      level <= Math.min(target, buildings[type].maxLevel);
      level++
    ) {
      if (checkCapacity) {
        const { cost, productionIncrease } = getBuildingConfig(type, level - 1, level);
        // Keep the advertised template viable as mine prices and housing change.
        // Storage and housing cost no population. Never recurse into Storage itself.
        while (
          type !== "STORAGE" &&
          Math.max(cost.titanium, cost.silicate, cost.isotope) > storage &&
          (levels.get("STORAGE") ?? 0) < buildings.STORAGE.maxLevel
        )
          raise("STORAGE", (levels.get("STORAGE") ?? 0) + 1);
        while (
          type !== "HOUSING_BLOCK" &&
          cost.population > free &&
          (levels.get("HOUSING_BLOCK") ?? 0) < buildings.HOUSING_BLOCK.maxLevel
        )
          raise("HOUSING_BLOCK", (levels.get("HOUSING_BLOCK") ?? 0) + 1);
        free -= cost.population;
        if (type === "HOUSING_BLOCK") free += productionIncrease;
        if (type === "STORAGE") storage += productionIncrease;
      }
      steps.push(type);
      levels.set(type, level);
    }
  }

  const mineCap = Math.max(...producers.map((type) => buildings[type].maxLevel));
  const all = Object.keys(buildings) as Building[];
  const last = Math.max(...all.map((type) => buildings[type].maxLevel));
  if (mode === "legacy") {
    // Recognize unchanged copies made with earlier storage and crew rules.
    raise("HOUSING_BLOCK", 1);
    for (let level = 1; level <= mineCap; level++) {
      for (const type of producers) raise(type, level);
      if (level === 3) raise("SHIPYARD", 1);
      if (level % 5 === 0) raise("STORAGE", level / 5);
      if (level % 10 === 0) raise("HOUSING_BLOCK", 1 + level / 10);
    }
    for (let level = 1; level <= last; level++) {
      raise("STORAGE", level + 10);
      for (const type of all)
        if (!producers.includes(type) && type !== "STORAGE") raise(type, level);
    }
    return steps;
  }

  // The first level opens an income stream. After that, titanium pays the
  // largest share of construction. Keep silicate close and let isotope trail.
  const industry = mode === "industrial";
  const lag = industry ? 3 : 2;
  for (let level = 1; level <= mineCap + lag; level++) {
    raise("TITANIUM_MINE", level);
    raise("SILICATE_MINE", Math.max(1, level - 1));
    raise("ISOTOPE_COLLECTOR", Math.max(1, level - lag));

    if (level === 5) {
      raise("SHIPYARD", 1);
      // Leave space for the fleet without placing any ship orders.
      for (const [type, count] of Object.entries(industry ? industryFleet : outpostFleet)) {
        free -= ships[type as keyof typeof ships].cost.population * count;
      }
    }
    if (level === 6) raise("STORAGE", 1);
    if (level === 7) raise("TRADING_HUB", 1);
    // Keep room for deliveries and put cheap government levels to work
    // before long mine upgrades. Capacity checks above still take priority.
    if (level >= 10 && level <= mineCap) {
      raise("STORAGE", Math.floor((level - 5) / 2));
      raise("GOVERNMENT_BUILDING", Math.floor((level - 8) * (industry ? 0.75 : 0.5)));
      raise("SHIPYARD", Math.min(industry ? 5 : 3, Math.floor(level / 6)));
      if (industry) raise("TRADING_HUB", Math.floor((level - 6) / 2));
      else {
        raise("PLANETARY_DEFENSE", Math.floor((level - 6) / 5));
        raise("SHIELD_GENERATOR", Math.floor((level - 8) / 5));
      }
    }
  }

  // An export world stops at its economic targets. An outpost can grow
  // into a capital without requiring the commander to switch templates.
  const finish: Building[] = industry ? ["STORAGE", "GOVERNMENT_BUILDING", "TRADING_HUB"] : all;
  for (let level = 1; level <= last; level++) {
    for (const type of finish) raise(type, level);
  }
  return steps;
}

export const basicOutpostSteps = buildPlan("outpost");
export const industrialCoreSteps = buildPlan("industrial");
const adaptivePlans = [
  basicOutpostSteps,
  industrialCoreSteps,
  buildPlan("legacy"),
  buildPlan("legacy", defaults.baseStorage),
  buildPlan("legacy", baseStorage, false),
];

// Edited plans keep the exact order chosen by the commander.
export function isAdaptivePlan(steps: string[]) {
  return adaptivePlans.some(
    (plan) =>
      steps === plan ||
      (steps.length === plan.length && steps.every((type, i) => type === plan[i])),
  );
}

// Captured colonies may have very little free housing or less actual storage
// than their starting buildings imply. Bring a planned prerequisite forward
// only when waiting for production cannot clear the block.
export function outpostPrerequisite(
  type: string,
  level: number,
  free: number,
  capacity: number,
  stock: { titanium: number; silicate: number; isotope: number },
) {
  const { cost } = getBuildingConfig(type, level - 1, level);
  if (cost.population > 0 && cost.population > free) return "HOUSING_BLOCK";
  if (
    cost.titanium > Math.max(capacity, stock.titanium) ||
    cost.silicate > Math.max(capacity, stock.silicate) ||
    cost.isotope > Math.max(capacity, stock.isotope)
  )
    return "STORAGE";
}
