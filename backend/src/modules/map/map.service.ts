import { visibleFieldFleets, fieldInfo, visibleStock } from "../mining/mining.service";
import { resourceEstimate, type Observations } from "./resourceEstimate";
import { protectedOwners } from "../users/protection";
import { visibleTo } from "../frontier/visibility";
import { regionSummary } from "../frontier/regions";
import { prisma } from "../../lib/prisma";
import { SpaceObjectType } from "../../generated/prisma";
const commander = {
  select: { isNpc: true, displayName: true, _count: { select: { planets: true } } },
};

// The outermost chart needs the extent of the whole galaxy, but no planet,
// commander, fleet or scan details. Keep the payload to one row per star.
export async function galaxyAtlas(userId: string) {
  const stars = await prisma.$queryRaw<{ development: number; star: object }[]>`
    SELECT s.id,s.name,s.x,s.y,g.development,'star' AS type,1 AS size,json_build_object(
      'stellarClass',g."stellarClass",'legacy',g.legacy,
      'owned',coalesce(bool_or(p."ownerId"=${userId}),false),
      'inhabited',count(*) FILTER(WHERE p."ownerId"<>'SYSTEM'),
      'planets',count(p.id),'asteroids',count(*) FILTER(WHERE m.type='ASTEROID')
    ) AS star
    FROM "SolarSystem" g JOIN "SpaceObject" s ON s.id=g.id
    LEFT JOIN "SpaceObject" m ON m."systemId"=g.id
    LEFT JOIN "Planet" p ON p.id=m.id
    GROUP BY g.id,s.id ORDER BY s.id`;
  return stars.map(({ development, star, ...row }) => ({
    ...row,
    star: { ...star, region: regionSummary(development) },
  }));
}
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
      AND: [visibleTo(userId)],
      ...(galaxy
        ? {
            OR: [
              {
                type: {
                  in: [SpaceObjectType.STAR, SpaceObjectType.WORMHOLE, SpaceObjectType.BLACK_HOLE],
                },
              },
              { asteroid: { rarity: 5 } },
            ],
          }
        : {}),
      NOT: [
        { wormhole: { isClosed: true } },
        { type: "SITE", OR: [{ siteKind: "SPENT" }, { siteEnds: { lte: new Date() } }] },
        // SQL NOT(timestamp < cutoff) also drops NULL, which means the field is active.
        { asteroid: { depletedAt: { not: null, lt: new Date(Date.now() - 120000) } } },
      ],
      x: { gte: minX, lte: maxX },
      y: { gte: minY, lte: maxY },
    },
    include: {
      primaryOf: {
        select: {
          stellarClass: true,
          development: true,
          legacy: true,
          members: { select: { type: true, planet: { select: { ownerId: true } } } },
        },
      },
      system: { select: { legacy: true, star: { select: { name: true, x: true, y: true } } } },
      planet: {
        include: {
          owner: commander,
          scanReports: {
            where: {
              userId: userId || "",
            },
          },
        },
      },
      asteroid: true,
      incomingFleets: visibleFieldFleets(userId),
      wormhole: true,
      conquest: {
        where: { isActive: true },
      },
    },
  });

  // Give the map and bot planners the same public status, without disclosing expiry.
  const protectedIds = await protectedOwners(
    prisma,
    spaceObjects.flatMap((o) => (o.planet ? [o.planet.ownerId] : [])),
  );
  return spaceObjects.map((o) => ({
    ...o,
    protected: o.planet ? protectedIds.has(o.planet.ownerId) : undefined,
  }));
};

export const getTargetInfo = async (
  targetX: number,
  targetY: number,
  originPlanetId: string,
  viewer?: string,
) => {
  const targetObject = await prisma.spaceObject.findFirst({
    where: { x: targetX, y: targetY, ...visibleTo(viewer) },
    include: {
      asteroid: true,
      planet: { select: { ownerId: true, planetType: true, owner: commander } },
      wormhole: true,
      conquest: {
        where: { isActive: true },
      },
    },
  });

  if (
    !targetObject ||
    targetObject.siteKind === "SPENT" ||
    (targetObject.siteEnds && +targetObject.siteEnds <= Date.now())
  ) {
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

export const getSpaceObjectResources = async (id: string, viewer?: string) => {
  const obj = await prisma.spaceObject.findUnique({
    where: { id, type: "ASTEROID", ...visibleTo(viewer) },
    select: {
      asteroid: true,
      incomingFleets: visibleFieldFleets(viewer),
      titanium: true,
      silicate: true,
      isotope: true,
    },
  });

  if (!obj) {
    throw new Error("Space object not found");
  }

  return {
    ...visibleStock(obj, obj.asteroid),
    field: obj.asteroid ? fieldInfo(obj.asteroid, obj, obj.incomingFleets, viewer) : null,
  };
};

export const getSpaceObjectReport = async (userId: string, targetId: string) => {
  const row = await prisma.scanReport.findUnique({
    where: { userId_planetId: { userId, planetId: targetId } },
    include: { planet: { select: { ownerId: true } } },
  });
  if (!row) return null;
  const { planet, ...report } = row;
  const data = report.data as Observations | null;
  if (data?.ownerId && data.ownerId !== planet.ownerId) return null;
  return {
    ...report,
    estimate: data?.ownerId === planet.ownerId ? resourceEstimate(data, report.createdAt) : undefined,
  };
};

export async function lastPlanet(id: string) {
  const planet = await prisma.planet.findUnique({ where: { id }, select: { ownerId: true } });
  return (
    !!planet &&
    planet.ownerId !== "SYSTEM" &&
    (await prisma.planet.count({ where: { ownerId: planet.ownerId } })) === 1
  );
}
