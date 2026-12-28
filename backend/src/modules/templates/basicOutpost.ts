import { buildings, defaults } from "../../config/balance";
import { baseStorage, getBuildingConfig } from "../buildings/buildings.config.service";

type Building = keyof typeof buildings;
const producers: Building[] = ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"];

// One entry is one target level. Use the same editable format as player plans.
function basicOutpost(checkCapacity: boolean, initialStorage = baseStorage) {
  let storage = initialStorage,
    free = 0;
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

  // Bring all three materials online before upgrading any of them. A small
  // shipyard allows the starter fleet to work while the economy grows.
  raise("HOUSING_BLOCK", 1);
  const mineCap = Math.max(...producers.map((type) => buildings[type].maxLevel));
  for (let level = 1; level <= mineCap; level++) {
    for (const type of producers) raise(type, level);
    if (level === 3) raise("SHIPYARD", 1);
    if (level % 5 === 0) raise("STORAGE", level / 5);
    if (level % 10 === 0) raise("HOUSING_BLOCK", 1 + level / 10);
  }

  // Develop the rest together. Advance storage before upgrades that need
  // most of a warehouse and keep expanding housing for the local fleet.
  const remaining = (Object.keys(buildings) as Building[]).filter(
    (type) => !producers.includes(type) && type !== "STORAGE",
  );
  for (
    let level = 1;
    level <= Math.max(...Object.values(buildings).map((b) => b.maxLevel));
    level++
  ) {
    raise("STORAGE", level + 10);
    for (const type of remaining) raise(type, level);
  }
  return steps;
}

const originalSteps = basicOutpost(false);
// Unedited copies saved through First Light v9 planned around a larger depot.
const previousSteps = basicOutpost(true, defaults.baseStorage);
export const basicOutpostSteps = basicOutpost(true);

// An unedited copy should behave like the preset. Keep other player orders strict.
export function isBasicOutpost(steps: string[]) {
  return (
    steps === basicOutpostSteps ||
    (steps.length === basicOutpostSteps.length &&
      (steps.every((type, i) => type === basicOutpostSteps[i]) ||
        steps.every((type, i) => type === previousSteps[i]) ||
        steps.every((type, i) => type === originalSteps[i])))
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
  if (cost.population > free) return "HOUSING_BLOCK";
  if (
    cost.titanium > Math.max(capacity, stock.titanium) ||
    cost.silicate > Math.max(capacity, stock.silicate) ||
    cost.isotope > Math.max(capacity, stock.isotope)
  )
    return "STORAGE";
}
