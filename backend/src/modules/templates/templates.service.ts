import {
  basicOutpostSteps,
  industrialCoreSteps,
  outpostFleet,
  industryFleet,
} from "./basicOutpost";
import { prisma } from "../../lib/prisma";
import { baseStorage, getBuildingConfig } from "../buildings/buildings.config.service";
import {
  rules,
  ships as shipConfigJson,
  buildings as availableBuildings,
} from "../../config/balance";

// The editor only needs these three numbers per level to validate a build
// order. Quote them once with the same rounding used to purchase an upgrade.
const buildingLimits = Object.fromEntries(
  Object.entries(availableBuildings).map(([type, { name, maxLevel }]) => {
    const levels = Array.from({ length: maxLevel }, (_, index) => {
      const { cost, productionIncrease } = getBuildingConfig(type, index, index + 1);
      return {
        workforce: cost.population,
        storage: Math.max(cost.titanium, cost.silicate, cost.isotope),
        productionIncrease,
      };
    });
    return [type, { name, maxLevel, levels }];
  }),
);

export const getConfig = () => ({
  baseStorage,
  startingCrew: rules.startingCrew,
  buildings: buildingLimits,
  ships: shipConfigJson,
});

export interface PredefinedTemplate {
  id: string;
  name: string;
  description: string;
  buildings: string[];
  ships: Record<string, number>;
  tagId: string | null;
  isPredefined: boolean;
}

export const PREDEFINED_TEMPLATES: PredefinedTemplate[] = [
  {
    id: "predefined-basic-outpost",
    name: "Basic Outpost",
    description:
      "Start all three mines, open the shipyard and hub, then add defenses. Eventually max out every building.",
    buildings: basicOutpostSteps,
    ships: outpostFleet,
    tagId: null,
    isPredefined: true,
  },
  {
    id: "predefined-industrial-core",
    name: "Industrial Core",
    description:
      "Favor titanium and expand the hub early for exports. Stop at Shipyard 5 and manage defenses yourself.",
    buildings: industrialCoreSteps,
    ships: industryFleet,
    tagId: null,
    isPredefined: true,
  },
];

// Helper simulation engine
export const simulateTemplate = (buildings: string[], ships: Record<string, number>) => {
  const errors: string[] = [];
  const trace: {
    step: number;
    type: string;
    description: string;
    housingLeft: number;
    storage: number;
  }[] = [];

  let storageCapacity = baseStorage;
  let populationCapacity = rules.startingCrew;
  let currentPopulation = 0;
  let shipyardLevel = 0;

  const buildingLevels: Record<string, number> = {};

  if (
    !Array.isArray(buildings) ||
    buildings.length > 1000 ||
    !ships ||
    typeof ships !== "object" ||
    Array.isArray(ships)
  )
    throw new Error("Invalid template");
  // 1. Simulate Buildings Step-by-Step
  buildings.forEach((type, idx) => {
    const nextLevel = (buildingLevels[type] || 0) + 1;
    buildingLevels[type] = nextLevel;

    try {
      const config = getBuildingConfig(type, nextLevel - 1, nextLevel);
      if (nextLevel > config.maxLevel) errors.push("Maximum level exceeded for " + config.name);
      const { cost, productionIncrease } = config;

      // Check storage
      const maxCost = Math.max(cost.titanium, cost.silicate, cost.isotope);
      if (maxCost > storageCapacity) {
        errors.push(
          `Step ${idx + 1}: ${config.name} L${nextLevel} cost (${maxCost.toLocaleString()} resources) exceeds storage capacity (${storageCapacity.toLocaleString()})`,
        );
      }

      // Check population
      if (currentPopulation + cost.population > populationCapacity) {
        errors.push(
          `Step ${idx + 1}: ${config.name} L${nextLevel} requires ${cost.population} workforce. Housing is full (${currentPopulation}/${populationCapacity})`,
        );
      }

      // Apply upgrades
      if (type === "HOUSING_BLOCK") {
        populationCapacity += productionIncrease;
      }
      if (type === "STORAGE") {
        storageCapacity += productionIncrease;
      }
      if (type === "SHIPYARD") {
        shipyardLevel = nextLevel;
      }

      // Consume population
      currentPopulation += cost.population;

      trace.push({
        step: idx + 1,
        type: `BUILD_${type}`,
        description: `Built ${config.name} Level ${nextLevel}`,
        housingLeft: populationCapacity - currentPopulation,
        storage: storageCapacity,
      });
    } catch (e: any) {
      errors.push(`Step ${idx + 1}: Invalid building type "${type}"`);
    }
  });

  // 2. Simulate Ships Requirements & Housing
  let totalShipPopulation = 0;
  Object.entries(ships).forEach(([shipType, count]) => {
    if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid fleet target");
    if (count === 0) return;

    const shipInfo = (shipConfigJson as Record<string, any>)[shipType];
    if (!shipInfo) {
      errors.push(`Invalid ship type: "${shipType}"`);
      return;
    }

    // Verify shipyard requirements
    const reqShipyard = shipInfo.requirements?.SHIPYARD || 0;
    if (shipyardLevel < reqShipyard) {
      errors.push(
        `Required shipyard level ${reqShipyard} for ${shipInfo.name} but only level ${shipyardLevel} is built`,
      );
    }

    // Track population/housing cost
    const shipPopCost = shipInfo.cost?.population || 0;
    totalShipPopulation += count * shipPopCost;
  });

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

export const getTemplates = async (
  userId: string,
  tx: import("../../generated/prisma").Prisma.TransactionClient = prisma,
) => {
  const customTemplates = await tx.planetTemplate.findMany({
    where: { userId },
    include: { tag: true },
  });

  const parsedCustom = customTemplates.map((t) => ({
    id: t.id,
    name: t.name,
    buildings: t.buildings as string[],
    ships: t.ships as Record<string, number>,
    tagId: t.tagId,
    tag: t.tag,
    isPredefined: false,
  }));

  return [...PREDEFINED_TEMPLATES, ...parsedCustom];
};

export const createTemplate = async (
  userId: string,
  name: string,
  buildings: string[],
  ships: Record<string, number>,
  tagId?: string | null,
) => {
  const trimmedName = name.trim();
  if (trimmedName.length < 1 || trimmedName.length > 50) {
    throw new Error("Template name must be between 1 and 50 characters");
  }

  // Validate the sequence using the simulation engine
  const sim = simulateTemplate(buildings, ships);
  if (!sim.valid) {
    throw new Error(`Invalid Template: ${sim.errors.join("; ")}`);
  }

  const cleanTagId = tagId || null;
  if (cleanTagId && !(await prisma.tag.count({ where: { id: cleanTagId, userId } })))
    throw new Error("Unknown tag");

  return await prisma.planetTemplate.create({
    data: {
      userId,
      name: trimmedName,
      buildings,
      ships,
      tagId: cleanTagId,
    },
    include: { tag: true },
  });
};

export const updateTemplate = async (
  userId: string,
  templateId: string,
  name: string,
  buildings: string[],
  ships: Record<string, number>,
  tagId?: string | null,
) => {
  const trimmedName = name.trim();
  if (trimmedName.length < 1 || trimmedName.length > 50) {
    throw new Error("Template name must be between 1 and 50 characters");
  }

  // Verify ownership
  const template = await prisma.planetTemplate.findFirst({
    where: { id: templateId, userId },
  });

  if (!template) {
    throw new Error("Template not found or not owned by user");
  }

  // Validate sequence
  const sim = simulateTemplate(buildings, ships);
  if (!sim.valid) {
    throw new Error(`Invalid Template: ${sim.errors.join("; ")}`);
  }

  const cleanTagId = tagId || null;
  if (cleanTagId && !(await prisma.tag.count({ where: { id: cleanTagId, userId } })))
    throw new Error("Unknown tag");

  return await prisma.planetTemplate.update({
    where: { id: templateId },
    data: {
      name: trimmedName,
      buildings,
      ships,
      tagId: cleanTagId,
    },
    include: { tag: true },
  });
};

export const deleteTemplate = async (userId: string, templateId: string) => {
  // Verify ownership
  const template = await prisma.planetTemplate.findFirst({
    where: { id: templateId, userId },
  });

  if (!template) {
    throw new Error("Template not found");
  }

  return prisma.$transaction(async (tx) => {
    await tx.planet.updateMany({
      where: { ownerId: userId, planId: templateId },
      data: { planId: null, autoShips: false, autoBuild: false, nextAutomation: null },
    });
    return tx.planetTemplate.delete({ where: { id: templateId, userId } });
  });
};
