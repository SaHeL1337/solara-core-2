import { constructionQueue, tech } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import { getCalcAvailableBuildings, governmentDiscount, plannedGovernment } from "./buildings.config.service";
import { order } from "../empire/orders";

export const getBuildings = async (userId: string, planetId: string) => {
  const planet = await prisma.planet.findFirst({
    where: { id: planetId, ownerId: userId },
    select: {
      buildings: true,
      queue: {
        where: { status: { in: ["PENDING", "BUILDING"] } },
        orderBy: { position: "asc" },
      },
      owner: {
        select: {
          researchedNodes: { select: { nodeId: true } },
          researchQueue: { select: { nodeId: true, finishedAt: true } },
        },
      },
    },
  });
  if (!planet) throw new Error("Planet not found or not owned by user");

  const { buildings: current, queue } = planet;
  const research = planet.owner!.researchedNodes.map((node) => node.nodeId);
  const slots = constructionQueue(research);
  const next = slots.nextQueueResearch;
  const levels = Object.fromEntries(current.map((b) => [b.type, b.level]));
  const planned: Record<string, number> = {};
  for (const { buildingType } of queue) planned[buildingType] = (planned[buildingType] ?? 0) + 1;

  const government = plannedGovernment(levels, planned);
  return {
    government: {
      level: government,
      reduction: governmentDiscount(government),
      nextReduction: governmentDiscount(government + 1),
    },
    available: getCalcAvailableBuildings(levels, planned, research),
    current,
    queue,
    ...slots,
    queueUnlock: next && {
      id: next,
      name: tech[next].name,
      costFlux: tech[next].costFlux,
      finishedAt: planet.owner!.researchQueue.find((q) => q.nodeId === next)?.finishedAt ?? null,
    },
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
