import { maxBuildQueue } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import {
  getBuildingConfig,
  getCalcAvailableBuildings,
  CalculatedBuildingInfo,
} from "./buildings.config.service";

import { order } from "../empire/orders";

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
    include: { researchedNodes: true },
  });
  const researchedNodes = user?.researchedNodes.map((r) => r.nodeId) || [];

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

  // Combine available buildings with current level state using config service
  const available = await calculateAvailableBuildings(planetId, userId, currentBuildings, queue);

  return {
    available,
    current: currentBuildings,
    queue,
    maxBuildQueue,
  };
};

export const addToQueue = async (userId: string, planetId: string, buildingType: string) =>
  (await order(userId, [planetId], { kind: "upgrade", type: buildingType })).item!;

export const getBuildingLevel = async (planetId: string, buildingType: string): Promise<number> => {
  const building = await prisma.planetBuilding.findUnique({
    where: { planetId_type: { planetId, type: buildingType } },
  });
  return building?.level || 0;
};
