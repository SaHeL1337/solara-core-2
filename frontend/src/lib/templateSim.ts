export interface SimTraceStep {
  step: number;
  type: string;
  description: string;
  housingLeft: number;
  storage: number;
}

export interface SimResult {
  valid: boolean;
  errors: string[];
  trace: SimTraceStep[];
  theoreticalRemainingHousing: number;
}

export type BuildingLimits = Record<
  string,
  {
    name: string;
    maxLevel: number;
    levels: { workforce: number; storage: number; productionIncrease: number }[];
  }
>;

export const simulateTemplate = (
  buildings: string[],
  ships: Record<string, number>,
  buildingsConfig: BuildingLimits,
  shipsConfig: Record<string, any>,
  baseStorage: number,
  startingCrew: number,
): SimResult => {
  const errors: string[] = [];
  const trace: SimTraceStep[] = [];

  let storageCapacity = baseStorage;
  let populationCapacity = startingCrew;
  let currentPopulation = 0;
  let shipyardLevel = 0;

  const buildingLevels: Record<string, number> = {};

  // 1. Simulate Buildings sequence
  buildings.forEach((type, idx) => {
    const nextLevel = (buildingLevels[type] || 0) + 1;
    buildingLevels[type] = nextLevel;

    const config = buildingsConfig[type];
    if (!config) {
      errors.push(`Step ${idx + 1}: Invalid building type "${type}"`);
      return;
    }

    const level = config.levels[nextLevel - 1];
    if (!level) {
      errors.push(`Step ${idx + 1}: Maximum level exceeded for ${config.name}`);
      return;
    }
    const { workforce, storage: maxCost, productionIncrease } = level;
    if (maxCost > storageCapacity) {
      errors.push(
        `Step ${idx + 1}: ${config.name} L${nextLevel} cost (${maxCost.toLocaleString()} resources) exceeds storage capacity (${storageCapacity.toLocaleString()})`,
      );
    }

    // Verify population housing limits
    if (currentPopulation + workforce > populationCapacity) {
      errors.push(
        `Step ${idx + 1}: ${config.name} L${nextLevel} requires ${workforce} workforce. Housing is full (${currentPopulation}/${populationCapacity})`,
      );
    }

    // Apply building capacity changes
    if (type === "HOUSING_BLOCK") populationCapacity += productionIncrease;
    if (type === "STORAGE") storageCapacity += productionIncrease;
    if (type === "SHIPYARD") {
      shipyardLevel = nextLevel;
    }

    // Add workforce
    currentPopulation += workforce;

    trace.push({
      step: idx + 1,
      type: `BUILD_${type}`,
      description: `Build ${config.name} Level ${nextLevel}`,
      housingLeft: populationCapacity - currentPopulation,
      storage: storageCapacity,
    });
  });

  // 2. Simulate Ships
  let totalShipPopulation = 0;
  Object.entries(ships).forEach(([shipType, count]) => {
    if (count <= 0) return;

    const meta = shipsConfig[shipType];
    if (!meta) {
      errors.push(`Invalid ship type: "${shipType}"`);
      return;
    }

    // Verify Shipyard requirement
    const reqShipyard = meta.requirements?.SHIPYARD || 0;
    if (shipyardLevel < reqShipyard) {
      errors.push(
        `Required shipyard level ${reqShipyard} for ${meta.name} but only level ${shipyardLevel} is built`,
      );
    }

    const popCost = meta.cost?.population || 0;
    totalShipPopulation += count * popCost;
  });

  // Verify ship housing limits
  if (currentPopulation + totalShipPopulation > populationCapacity) {
    errors.push(
      `Target ships require ${totalShipPopulation} housing, but only ${
        populationCapacity - currentPopulation
      } available`,
    );
  }

  trace.push({
    step: buildings.length + 1,
    type: "SHIPS",
    description: `Construct target ships (${
      Object.entries(ships)
        .filter(([_, count]) => count > 0)
        .map(([type, count]) => `${type} x${count}`)
        .join(", ") || "None"
    })`,
    housingLeft: populationCapacity - currentPopulation - totalShipPopulation,
    storage: storageCapacity,
  });

  return {
    valid: errors.length === 0,
    errors,
    trace,
    theoreticalRemainingHousing: populationCapacity - currentPopulation - totalShipPopulation,
  };
};
