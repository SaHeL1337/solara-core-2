import { prisma } from "../../lib/prisma";
import { SpaceObjectType } from "../../generated/prisma";
export const getObjectsInBounds = async (
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  userId?: string,
  galaxy = false,
) => {
  const spaceObjects = await prisma.spaceObject.findMany({
    where: {
      ...(galaxy
        ? { type: { in: [SpaceObjectType.STAR, SpaceObjectType.WORMHOLE, SpaceObjectType.BLACK_HOLE] } }
        : {}),
      NOT: { wormhole: { isClosed: true } },
      x: { gte: minX, lte: maxX },
      y: { gte: minY, lte: maxY },
    },
    include: {
      primaryOf: {
        select: {
          stellarClass: true,
          legacy: true,
          members: { select: { type: true, planet: { select: { ownerId: true } } } },
        },
      },
      system: { select: { legacy: true, star: { select: { name: true, x: true, y: true } } } },
      planet: {
        include: {
          scanReports: {
            where: {
              userId: userId || "",
            },
          },
        },
      },
      wormhole: true,
      conquest: {
        where: { isActive: true },
      },
    },
  });

  return spaceObjects;
};

export const getTargetInfo = async (targetX: number, targetY: number, originPlanetId: string) => {
  const targetObject = await prisma.spaceObject.findFirst({
    where: { x: targetX, y: targetY },
    include: {
      planet: { select: { ownerId: true, planetType: true } },
      wormhole: true,
      conquest: {
        where: { isActive: true },
      },
    },
  });

  if (!targetObject) {
    throw new Error("No object found at these coordinates");
  }

  const originPlanet = await prisma.planet.findUnique({
    where: { id: originPlanetId },
    include: {
      spaceObject: true,
    },
  });

  if (!originPlanet) {
    throw new Error("Origin planet not found");
  }

  const dx = targetObject.x - originPlanet.spaceObject.x;
  const dy = targetObject.y - originPlanet.spaceObject.y;
  const distance = Math.sqrt(dx * dx + dy * dy);

  return { targetObject, distance };
};

export const getSpaceObjectResources = async (id: string) => {
  const obj = await prisma.spaceObject.findUnique({
    where: { id, type: "ASTEROID" },
    select: {
      titanium: true,
      silicate: true,
      isotope: true,
    },
  });

  if (!obj) {
    throw new Error("Space object not found");
  }

  return obj;
};

export const getSpaceObjectReport = async (userId: string, targetId: string) => {
  const planet = await prisma.planet.findFirst({
    where: { spaceObject: { id: targetId } },
  });

  if (!planet) {
    return null;
  }

  const report = await prisma.scanReport.findUnique({
    where: {
      userId_planetId: {
        userId,
        planetId: planet.id,
      },
    },
  });

  const owner = (report?.data as { ownerId?: string } | null)?.ownerId;
  return owner && owner !== planet.ownerId ? null : report;
};
