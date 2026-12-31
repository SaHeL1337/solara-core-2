import { neutralWorld } from "../resources/population";
import { PlanetType, Prisma } from "../../generated/prisma";
import { randomInt } from "node:crypto";
import { rules } from "../../config/balance";
import { core, homeLimit, radius, separated } from "./galaxy";
import { outpost, starterHome, type Point } from "./map.generator";
import { storageCapacity } from "../buildings/buildings.config.service";

type Tx = Prisma.TransactionClient;
export type Site = Point & {
  id: string;
  systemId: string;
  occupied: boolean;
  clear: boolean;
  available: boolean;
};

// Old systems can have garrisons on every planet. Add an open world on the
// first settlement of such a system, without disarming any existing planet.
export async function addOutpost(tx: Tx, star: Point & { id: string }) {
  const { name } = await tx.spaceObject.findUniqueOrThrow({
    where: { id: star.id },
    select: { name: true },
  });
  const nearby = await tx.spaceObject.findMany({
    where: { x: { gte: star.x - 16, lte: star.x + 16 }, y: { gte: star.y - 16, lte: star.y + 16 } },
    select: { x: true, y: true, name: true, systemId: true, type: true },
  });
  const planets = nearby.filter((p) => p.systemId === star.id && p.type === "PLANET");
  if (planets.length >= 9) return;
  const suffix = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][planets.length];
  for (let i = 0; i < 240; i++) {
    const r = 12 - (i % 5),
      a = 2.399963 * i + star.x;
    const point = {
      x: star.x + Math.round(r * Math.cos(a)),
      y: star.y + Math.round(0.8 * r * Math.sin(a)),
    };
    if (!nearby.every((p) => separated(p, point))) continue;
    const { buildings: levels, ships, ...world } = outpost(point, name + " " + suffix);
    const { buildings, ...population } = neutralWorld(levels, ships);
    const types = Object.values(PlanetType);
    const object = await tx.spaceObject.create({ data: { ...world, systemId: star.id } });
    await tx.planet.create({
      data: {
        id: object.id,
        ownerId: "SYSTEM",
        planetType: types[randomInt(types.length)],
        ...population,
        storageCapacity: storageCapacity(0),
        buildings: { create: buildings },
      },
    });
    return object.id;
  }
}

// A system can host several starts. Always leave two neutral planets, including
// the easiest raid if one remains. Colonial expansion isn't subject to this cap.
export function chooseHome(star: Point, planets: Site[]) {
  const settled = planets.filter((p) => p.occupied);
  const wild = planets.filter((p) => !p.occupied);
  if (wild.length < 3 || settled.length >= homeLimit(star)) return;
  const reserve = wild.find((p) => p.clear);
  const distance = (p: Point) =>
    Math.min(...settled.map((w) => Math.hypot(w.x - p.x, w.y - p.y)), 24);
  return wild
    .filter((p) => p !== reserve && p.available && distance(p) >= 8)
    .sort((a, b) => distance(b) - distance(a) || radius(a, star) - radius(b, star))[0];
}

export async function settleExisting(tx: Tx, userId: string, skip: string[]) {
  const stars = await tx.$queryRaw<(Point & { id: string; settled: number })[]>`
    SELECT s.id,s.x,s.y,count(*) FILTER (WHERE p."ownerId"<>'SYSTEM')::int AS settled
    FROM "SpaceObject" s JOIN "SolarSystem" g ON g.id=s.id AND NOT g.legacy
    JOIN "SpaceObject" m ON m."systemId"=s.id JOIN "Planet" p ON p.id=m.id
    WHERE NOT s.id=ANY(${skip}::text[]) GROUP BY s.id
    HAVING count(*) FILTER(WHERE p."ownerId"<>'SYSTEM')<3
       AND count(*) FILTER(WHERE p."ownerId"='SYSTEM')>=3
    ORDER BY (count(*) FILTER(WHERE p."ownerId"<>'SYSTEM')>0) DESC,
      (s.x-${core.x})::float^2+((s.y-${core.y})/0.8)^2, s.id`;
  for (const star of stars) {
    if (star.settled >= homeLimit(star)) continue;
    const planets = await tx.$queryRaw<Site[]>`
      SELECT s.id,s.x,s.y,s."systemId",p."ownerId"<>'SYSTEM' AS occupied,
        NOT EXISTS(SELECT FROM "PlanetShip" h WHERE h."planetId"=p.id AND h.count>0)
          AND NOT EXISTS(SELECT FROM "PlanetBuilding" b WHERE b."planetId"=p.id AND b.type='PLANETARY_DEFENSE' AND b.level>0) AS clear,
        NOT EXISTS(SELECT FROM "ScanReport" r WHERE r."planetId"=p.id)
          AND NOT EXISTS(SELECT FROM "Conquest" c WHERE c."spaceObjectId"=p.id)
          AND NOT EXISTS(SELECT FROM "BuildingQueue" q WHERE q."planetId"=p.id)
          AND NOT EXISTS(SELECT FROM "ShipQueue" q WHERE q."planetId"=p.id)
          AND NOT EXISTS(SELECT FROM "FleetMovement" f WHERE f."targetId"=p.id AND f.status<>'COMPLETED')
          AS available
      FROM "SpaceObject" s JOIN "Planet" p ON p.id=s.id WHERE s."systemId"=${star.id} ORDER BY s.id`;
    const choice = chooseHome(star, planets);
    if (!choice) continue;
    const id = choice.id;
    // Serialize the final eligibility check with a concurrent fleet dispatch.
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM "Planet" WHERE id=${id} AND "ownerId"='SYSTEM' FOR UPDATE SKIP LOCKED`;
    if (!locked.length) continue;
    if (await tx.fleetMovement.findFirst({ where: { targetId: id, status: { not: "COMPLETED" } } }))
      continue;
    if (await tx.scanReport.count({ where: { planetId: id } })) continue;
    const { name, titanium, silicate, isotope, buildings, ships } = starterHome(choice);
    await tx.planetShip.deleteMany({ where: { planetId: id } });
    await tx.planetBuilding.deleteMany({ where: { planetId: id } });
    await tx.planet.update({
      where: { id },
      data: {
        owner: { connect: { id: userId } },
        population: rules.startingCrew,
        populationCapacity: rules.startingCapacity,
        storageCapacity: storageCapacity(buildings?.find((b) => b.type === "STORAGE")?.level ?? 0),
        buildings: { create: buildings },
        ships: { create: ships },
        spaceObject: { update: { name, titanium, silicate, isotope, updatedAt: new Date() } },
      },
    });
    if (!star.settled && !planets.some((p) => p.clear)) await addOutpost(tx, star);
    return star.id;
  }
}
