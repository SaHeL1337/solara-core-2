import { equipment } from "../mining/rules";
import { prisma } from "../../lib/prisma";
import { getCalcAvailableShips, getShipConfig } from "./ships.config.service";
import { ResourceService } from "../resources/resourc.service";
import { QueueStatus } from "../../generated/prisma";
import shipTypes from "../../config/ships.json";

// Keep dashboard polling read-only. An order can disappear either on completion
// or when a siege destroys it. Return final counts for the orders being watched
// in the same snapshot as the live queue, without sending the planet's history.
export async function getProduction(userId: string, planetId: string, watch: string[]) {
  const rows = await prisma.shipQueue.findMany({
    where: {
      planetId,
      planet: { ownerId: userId },
      OR: [
        { status: { in: [QueueStatus.PENDING, QueueStatus.BUILDING] } },
        { status: QueueStatus.COMPLETED, id: { in: watch.slice(0, 12) } },
      ],
    },
    select: {
      id: true,
      shipType: true,
      status: true,
      startedAt: true,
      pausedAt: true,
      quantity: true,
      completedCount: true,
      durationSec: true,
    },
    orderBy: { position: "asc" },
  });
  return rows.map((row) => ({
    ...row,
    name: shipTypes[row.shipType as keyof typeof shipTypes]?.name ?? row.shipType,
  }));
}

export const getShips = async (userId: string, planetId: string) => {
  const planet = await prisma.planet.findUnique({
    where: { id: planetId },
  });

  if (!planet || planet.ownerId !== userId) {
    throw new Error("Planet not found or not owned by user");
  }

  const currentShips = await prisma.planetShip.findMany({
    where: { planetId },
  });

  const queue = await prisma.shipQueue.findMany({
    where: {
      planetId,
      status: { in: [QueueStatus.PENDING, QueueStatus.BUILDING] },
    },
    orderBy: { position: "asc" },
  });

  // Get shipyard level to calculate build times and requirements
  const shipyard = await prisma.planetBuilding.findUnique({
    where: { planetId_type: { planetId, type: "SHIPYARD" } },
  });
  const shipyardLevel = shipyard?.level || 0;

  await ResourceService.sync(planetId);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { researchedNodes: true },
  });
  const researchedNodes = user?.researchedNodes.map((r) => r.nodeId) || [];
  const playerClass = user?.playerClass || null;

  const available = getCalcAvailableShips(shipyardLevel, researchedNodes, playerClass);

  return {
    available,
    mining: equipment(researchedNodes, playerClass),
    current: currentShips, // Ships currently owned
    queue,
    shipyardLevel,
  };
};

export const queueShips = async (
  userId: string,
  planetId: string,
  shipType: string,
  quantity: number,
) => {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new Error("Quantity must be greater than 0");
  }

  // Check if planet is under active siege/conquest
  const activeConquest = await prisma.conquest.findUnique({
    where: { spaceObjectId: planetId },
  });
  if (activeConquest && activeConquest.isActive) {
    throw new Error("Cannot build ships while under siege");
  }

  const shipyard = await prisma.planetBuilding.findUnique({
    where: { planetId_type: { planetId, type: "SHIPYARD" } },
  });
  const shipyardLevel = shipyard?.level || 0;

  const config = getShipConfig(shipType, shipyardLevel);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { researchedNodes: true },
  });
  const researchedNodes = user?.researchedNodes.map((r) => r.nodeId) || [];
  const missingTech = config.requiredTech?.filter((t) => !researchedNodes.includes(t)) || [];
  if (missingTech.length > 0) {
    throw new Error(`Missing required tech: ${missingTech.join(", ")}`);
  }

  // Class restriction check
  if (config.allowedClasses && user?.playerClass) {
    if (!config.allowedClasses.includes(user.playerClass)) {
      throw new Error(`This ship can only be built by ${config.allowedClasses.join(", ")} class`);
    }
  }

  // Requirement check
  let meetsRequirements = true;
  for (const [reqBuilding, reqLevel] of Object.entries(config.requirements)) {
    if (reqBuilding === "SHIPYARD" && shipyardLevel < reqLevel) {
      meetsRequirements = false;
      break;
    }
  }

  if (!meetsRequirements) {
    throw new Error("Requirements not met to build this ship");
  }

  const costTitanium = config.cost.titanium * quantity;
  const costSilicate = config.cost.silicate * quantity;
  const costIsotope = config.cost.isotope * quantity;
  const costPopulation = (config.cost.population || 0) * quantity;
  const durationSec = config.buildTimeInSeconds;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${planetId} FOR UPDATE`;
    if (await tx.conquest.count({ where: { spaceObjectId: planetId, isActive: true } }))
      throw new Error("Shipyard paused during siege");
    const planetObj = await tx.planet.findUnique({
      where: { id: planetId },
      include: { spaceObject: true },
    });

    if (!planetObj || planetObj.ownerId !== userId || !planetObj.spaceObject) {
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

    // Deduct resources
    await tx.spaceObject.update({
      where: { id: planetId },
      data: {
        titanium: spaceObject.titanium - costTitanium,
        silicate: spaceObject.silicate - costSilicate,
        isotope: spaceObject.isotope - costIsotope,
      },
    });

    await tx.planet.update({
      where: { id: planetId },
      data: {
        population: { decrement: costPopulation },
      },
    });

    const currentQueueCount = await tx.shipQueue.count({
      where: {
        planetId,
        status: { in: [QueueStatus.PENDING, QueueStatus.BUILDING] },
      },
    });

    const isFirstInQueue = currentQueueCount === 0;

    let nextPosition = 0;
    if (!isFirstInQueue) {
      const lastQueueItem = await tx.shipQueue.findFirst({
        where: {
          planetId,
          status: { in: [QueueStatus.PENDING, QueueStatus.BUILDING] },
        },
        orderBy: { position: "desc" },
      });
      if (lastQueueItem) {
        nextPosition = lastQueueItem.position + 1;
      }
    }

    return await tx.shipQueue.create({
      data: {
        planetId,
        shipType,
        quantity,
        costTitanium,
        costSilicate,
        costIsotope,
        durationSec,
        position: nextPosition,
        status: isFirstInQueue ? QueueStatus.BUILDING : QueueStatus.PENDING,
        ...(isFirstInQueue ? { startedAt: new Date() } : {}),
        completedCount: 0,
      },
    });
  });
};
