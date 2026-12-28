import { equipment } from "../mining/rules";
import { prisma } from "../../lib/prisma";
import { getCalcAvailableShips } from "./ships.config.service";
import { order } from "../empire/orders";
import { QueueStatus } from "../../generated/prisma";
import { ships as shipTypes } from "../../config/balance";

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

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { researchedNodes: true },
  });
  const researchedNodes = user?.researchedNodes.map((r) => r.nodeId) || [];
  const playerClass = user?.playerClass || null;

  const available = getCalcAvailableShips(shipyardLevel, researchedNodes, playerClass);

  const mining = equipment(researchedNodes, playerClass);
  for (const [type, model] of Object.entries(mining)) {
    available[type].description =
      `Extracts ${model.rate} units per minute. Carries ${model.capacity} units per expedition.`;
  }
  return {
    available,
    mining,
    current: currentShips, // Ships currently owned
    queue,
    shipyardLevel,
  };
};

export const queueShips = async (userId: string, planetId: string, shipType: string, quantity: number) =>
  (await order(userId, [planetId], { kind: "ship", type: shipType, quantity })).item!;
