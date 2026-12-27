import { prisma } from "../../lib/prisma";
import {
  getBuildingConfig,
  getCalcAvailableBuildings,
  CalculatedBuildingInfo,
} from "./buildings.config.service";

import { ResourceService } from "../resources/resourc.service";

export const calculateAvailableBuildings = async (
  planetId: string,
  userId: string,
  currentBuildings?: any[],
  queue?: any[],
): Promise<Record<string, CalculatedBuildingInfo>> => {
  if (!currentBuildings) {
    currentBuildings = await prisma.planetBuilding.findMany({
      where: { planetId },
    });
  }
  if (!queue) {
    queue = await prisma.buildingQueue.findMany({
      where: { planetId, status: { in: ["PENDING", "BUILDING"] } },
    });
  }

  const currentLevelsMap = currentBuildings.reduce(
    (acc, b) => {
      acc[b.type] = b.level;
      return acc;
    },
    {} as Record<string, number>,
  );

  const inQueueCountMap = queue.reduce(
    (acc, q) => {
      acc[q.buildingType] = (acc[q.buildingType] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { researchedNodes: true }
  });
  const researchedNodes = user?.researchedNodes.map(r => r.nodeId) || [];

  return getCalcAvailableBuildings(currentLevelsMap, inQueueCountMap, researchedNodes);
};

export const getBuildings = async (userId: string, planetId: string) => {
  // Verify planet ownership
  const planet = await prisma.planet.findUnique({
    where: { id: planetId },
  });

  if (!planet || planet.ownerId !== userId) {
    throw new Error("Planet not found or not owned by user");
  }

  // Fetch current buildings
  const currentBuildings = await prisma.planetBuilding.findMany({
    where: { planetId },
  });

  // Fetch active queue
  const queue = await prisma.buildingQueue.findMany({
    where: { planetId, status: { in: ["PENDING", "BUILDING"] } },
    orderBy: { startedAt: "asc" },
  });

  // update planet resources
  await ResourceService.sync(planetId);

  // Combine available buildings with current level state using config service
  const available = await calculateAvailableBuildings(
    planetId,
    userId,
    currentBuildings,
    queue,
  );

  return {
    available,
    current: currentBuildings,
    queue,
  };
};

import gameConfig from "../../config/game.json";

export const addToQueue = async (
  userId: string,
  planetId: string,
  buildingType: string,
) => {
  return await prisma.$transaction(async (tx) => {
    const maxBuildQueue = gameConfig.maxBuildQueue || 3;

    // 1. Validate the queue limit (maxBuildQueue slots)
    const currentQueueCount = await tx.buildingQueue.count({
      where: { planetId, status: { in: ["PENDING", "BUILDING"] } },
    });

    if (currentQueueCount >= maxBuildQueue) {
      throw new Error(`Queue is full (max ${maxBuildQueue} buildings)`);
    }

    // 2. Determine target level
    const existingBuilding = await tx.planetBuilding.findUnique({
      where: { planetId_type: { planetId, type: buildingType } },
    });

    const itemsInQueue = await tx.buildingQueue.count({
      where: { planetId, buildingType, status: { in: ["PENDING", "BUILDING"] } },
    });

    const currentLevel = existingBuilding?.level || 0;
    const targetLevel = currentLevel + itemsInQueue + 1;

    // 3. Game Math: Calculate costs and time (Scales with level) using config service
    const calcConfig = getBuildingConfig(buildingType, currentLevel, targetLevel);

    const user = await tx.user.findUnique({
      where: { id: userId },
      include: { researchedNodes: true }
    });
    const researchedNodes = user?.researchedNodes.map(r => r.nodeId) || [];
    const missingTech = calcConfig.requiredTech?.filter(t => !researchedNodes.includes(t)) || [];
    if (missingTech.length > 0) {
      throw new Error(`Missing required tech: ${missingTech.join(", ")}`);
    }

    const costFlux = calcConfig.cost.flux;
    const costTitanium = calcConfig.cost.titanium;
    const costSilicate = calcConfig.cost.silicate;
    const costIsotope = calcConfig.cost.isotope;
    const costPopulation = calcConfig.cost.population || 0;
    const durationSec = calcConfig.buildTimeInSeconds;

    if (calcConfig.maxLevel < targetLevel) {
      throw new Error("Max level reached");
    }

    //remove resources from the spaceObject if there is enough
    const planetObj = await tx.planet.findUnique({
      where: { id: planetId },
      include: { spaceObject: true },
    });

    if (!planetObj || !planetObj.spaceObject) {
      throw new Error("Planet or SpaceObject not found");
    }

    const spaceObject = planetObj.spaceObject;

    if (spaceObject.titanium < costTitanium) {
      throw new Error("Not enough titanium");
    }

    if (spaceObject.silicate < costSilicate) {
      throw new Error("Not enough silicate");
    }

    if (spaceObject.isotope < costIsotope) {
      throw new Error("Not enough isotope");
    }

    if (planetObj.population < costPopulation) {
      throw new Error("Not enough population");
    }

    const player = await tx.user.findUnique({
      where: { id: userId },
    });

    if (!player) {
      throw new Error("Player not found");
    }

    //check if user has enough flux
    if (player.flux < costFlux) {
      throw new Error("Not enough flux");
    }

    await tx.spaceObject.update({
      where: { id: planetId },
      data: {
        titanium: spaceObject.titanium - costTitanium,
        silicate: spaceObject.silicate - costSilicate,
        isotope: spaceObject.isotope - costIsotope,
      },
    });

    await tx.planet.update({
      where: { id: planetId,ownerId:userId,population:{gte:costPopulation} },
      data: {
        population: {decrement:costPopulation},
      },
    });

    await tx.user.update({
      where: { id: userId },
      data: {
        flux: { decrement: costFlux },
      },
    });

    // 4. Create the record
    const isFirstInQueue = currentQueueCount === 0;
    
    let startedAt = new Date();
    let nextPosition = 0;
    if (!isFirstInQueue) {
      const lastQueueItem = await tx.buildingQueue.findFirst({
        where: { planetId, status: { in: ["PENDING", "BUILDING"] } },
        orderBy: { finishedAt: "desc" },
      });
      if (lastQueueItem) {
        nextPosition = lastQueueItem.position + 1;
        if (lastQueueItem.finishedAt) {
          startedAt = lastQueueItem.finishedAt > startedAt ? lastQueueItem.finishedAt : startedAt;
        }
      }
    }

    const finishedAt = new Date(startedAt.getTime() + durationSec * 1000);

    return await tx.buildingQueue.create({
      data: {
        planetId,
        buildingType,
        targetLevel,
        costFlux,
        costTitanium,
        costSilicate,
        costIsotope,
        durationSec,
        position: nextPosition,
        status: "BUILDING",
        startedAt,
        finishedAt,
      },
    });
  });
};

export const getBuildingLevel = async (
  planetId: string,
  buildingType: string,
): Promise<number> => {
  const building = await prisma.planetBuilding.findUnique({
    where: { planetId_type: { planetId, type: buildingType } },
  });
  return building?.level || 0;
};
