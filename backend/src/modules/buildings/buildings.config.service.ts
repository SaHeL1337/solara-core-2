import { siegeDamage } from "../conquest/progress";
import { shieldPercent } from "../combat/engine";
import { live, buildings as availableBuildings } from "../../config/balance";

export interface BuildingCostInfo {
  titanium: number;
  silicate: number;
  isotope: number;
  flux: number;
  population: number;
}

export interface CalculatedBuildingInfo {
  type: string;
  name: string;
  description: string;
  level: number;
  targetLevel: number;
  cost: BuildingCostInfo;
  maxLevel: number;
  production: number;
  productionIncrease: number;
  buildTimeInSeconds: number;
  baseSeconds?: number;
  requiredTech?: string[];
  missingTech?: string[];
}

export const evaluateFormula = (
  formula: string | number,
  level: number,
): number => {
  if (typeof formula === "number") return formula;
  const jsFormula = formula.replace(/\^/g, "**");
  try {
    // eslint-disable-next-line no-new-func
    const result = new Function("level", `return ${jsFormula};`)(level);
    return isNaN(result) ? 0 : Math.floor(result);
  } catch (e) {
    console.error("Formula evaluation failed:", formula, e);
    return 0;
  }
};

export const baseStorage = live.rules.baseStorage;

export function storageCapacity(level: number, balance = live) {
  return balance.rules.baseStorage + evaluateFormula(balance.buildings.STORAGE.production, level);
}

export const getBuildingConfig = (
  buildingType: string,
  currentLevel: number,
  targetLevel: number,
  catalog = availableBuildings,
): Omit<CalculatedBuildingInfo, "level" | "targetLevel"> => {
  const config = (catalog as Record<string, any>)[buildingType];
  if (!config) {
    throw new Error(`Building type ${buildingType} not found`);
  }

  const output = (level: number) => {
    if (buildingType === "PLANETARY_DEFENSE") return siegeDamage(level);
    if (buildingType === "SHIELD_GENERATOR") return shieldPercent(level);
    return level > 0 ? evaluateFormula(config.production || 0, level) : 0;
  };
  return {
    type: buildingType,
    name: config.name,
    description: buildingType === "PLANETARY_DEFENSE"
      ? "Boosts garrison and guard defense by 1.5% per level. Fires every five minutes during a siege."
      : buildingType === "SHIELD_GENERATOR"
        ? "Protects 1% of each stored material per level from each fleet raid."
        : config.description,
    cost: {
      titanium: config.cost?.titanium
        ? evaluateFormula(config.cost.titanium, targetLevel)
        : 0,
      silicate: config.cost?.silicate
        ? evaluateFormula(config.cost.silicate, targetLevel)
        : 0,
      isotope: config.cost?.isotope
        ? evaluateFormula(config.cost.isotope, targetLevel)
        : 0,
      flux: config.cost?.flux
        ? evaluateFormula(config.cost.flux, targetLevel)
        : 0,
      population: config.cost?.population
        ? evaluateFormula(config.cost.population, targetLevel)
        : 0,
    },
    maxLevel: config.maxLevel,
    production: output(currentLevel),
    productionIncrease: output(targetLevel) - output(targetLevel - 1),
    buildTimeInSeconds: config.buildTimeInSeconds
      ? evaluateFormula(config.buildTimeInSeconds, targetLevel)
      : Math.max(60 * targetLevel, 60),
    requiredTech: config.requiredTech,
  };
};

// Use tenths of a percent so rounding to whole seconds is consistent.
export function governmentDiscount(level: number, balance = live) {
  const max = balance.buildings.GOVERNMENT_BUILDING.maxLevel;
  return Math.round(Math.max(0, Math.min(max, level)) * balance.rules.governmentPercent * 10) / 10;
}

export function constructionSeconds(baseSeconds: number, government: number, balance = live, industrial = false) {
  const remaining = 1000 - Math.round(governmentDiscount(government, balance) * 10);
  return Math.max(1, Math.ceil((baseSeconds * remaining * (industrial ? 9 : 10)) / 10000));
}

// Orders run in sequence. An earlier Government upgrade is complete when this
// one starts, while the level being purchased cannot discount itself.
export function constructionQuote(type: string, current: number, target: number, government: number, industrial = false) {
  const config = getBuildingConfig(type, current, target);
  return {
    ...config,
    baseSeconds: config.buildTimeInSeconds,
    buildTimeInSeconds: constructionSeconds(config.buildTimeInSeconds, government, live, industrial),
  };
}

export function plannedGovernment(levels: Record<string, number>, queued: Record<string, number>) {
  return (levels.GOVERNMENT_BUILDING ?? 0) + (queued.GOVERNMENT_BUILDING ?? 0);
}

export const getCalcAvailableBuildings = (
  currentLevelsMap: Record<string, number>,
  inQueueCountMap: Record<string, number>,
  researchedNodes: string[] = [],
): Record<string, CalculatedBuildingInfo> => {
  const buildingsMap: Record<string, CalculatedBuildingInfo> = {};
  const government = plannedGovernment(currentLevelsMap, inQueueCountMap);

  for (const type of Object.keys(availableBuildings)) {
    const currentLevel = currentLevelsMap[type] || 0;
    const itemsInQueue = inQueueCountMap[type] || 0;
    const targetLevel = currentLevel + itemsInQueue + 1;

    const configInfo = constructionQuote(type, currentLevel, targetLevel, government, researchedNodes.includes("INDUSTRIAL"));
    const missingTech = configInfo.requiredTech?.filter(t => !researchedNodes.includes(t)) || [];

    buildingsMap[type] = {
      ...configInfo,
      level: currentLevel,
      targetLevel,
      missingTech,
    };
  }

  return buildingsMap;
};
