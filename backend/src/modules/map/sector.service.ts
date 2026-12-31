import { neutralWorld } from "../resources/population";
import { botsEnabled } from "../bots/universe";
import { settleExisting } from "./settlement";
import { rules } from "../../config/balance";
import { deposit, idleExpiry } from "../mining/rules";
import { stageOf } from "../frontier/regions";
import { randomInt, randomUUID } from "node:crypto";
import { PlanetType, Prisma } from "../../generated/prisma";
import { generateSector, starterHome, type Body, type Point } from "./map.generator";
import { storageCapacity } from "../buildings/buildings.config.service";

// Signup, respawn and legacy indexing all allocate coordinates under the same transaction lock.
export async function lockGalaxy(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(739242)`;
}

export async function createSector(
  tx: Prisma.TransactionClient,
  userId: string,
  skip: string[] = [],
) {
  if (await settleExisting(tx, userId, skip)) return;
  const existing = await tx.spaceObject.findMany({ select: { x: true, y: true, type: true } });
  const stars = await tx.spaceObject.findMany({ where: { type: "STAR" }, select: { name: true } });
  const { home, systems, deepSpace } = generateSector(
    existing,
    userId,
    new Set(stars.map((s) => s.name)),
    botsEnabled(),
  );
  const primaries = systems.map((s) => ({ id: randomUUID(), ...s.star }));
  await tx.spaceObject.createMany({ data: primaries });
  await tx.solarSystem.createMany({
    data: systems.map((s, i) => ({ id: primaries[i].id, stellarClass: s.stellarClass })),
  });

  await populate(tx, userId, home, [
    ...systems.map((s, i) => ({ systemId: primaries[i].id, bodies: s.members })),
    { systemId: null, bodies: deepSpace },
  ]);
}

// Repeat playtests in an isolated starter system can reuse the same sites.
// Use the signup code for every building, ship, deposit and starting grant.
export async function recreateHome(
  tx: Prisma.TransactionClient,
  userId: string,
  site: Point & { systemId: string; fields: Point[] },
) {
  const home = starterHome(site);
  const fields: Body[] = site.fields.map(({ x, y }) => ({
    x,
    y,
    type: "ASTEROID",
    name: "Asteroid Field",
    titanium: 0,
    silicate: 0,
    isotope: 0,
  }));
  const system = await tx.solarSystem.findUniqueOrThrow({ where: { id: site.systemId } });
  await populate(
    tx,
    userId,
    home,
    [{ systemId: site.systemId, bodies: [home, ...fields] }],
    stageOf(system.development),
  );
}

async function populate(
  tx: Prisma.TransactionClient,
  userId: string,
  home: Body,
  groups: { systemId: string | null; bodies: Body[] }[],
  regionStage = 0,
) {
  function member(body: Body, systemId: string | null) {
    const { ships, buildings, ...fields } = body;
    const id = randomUUID();
    const capacity =
      body.type === "PLANET"
        ? storageCapacity(buildings?.find((b) => b.type === "STORAGE")?.level ?? 0)
        : undefined;
    // Wild deposits can roll up to 5,999 even on worlds with no warehouse.
    if (capacity !== undefined && body !== home) {
      for (const key of ["titanium", "silicate", "isotope"] as const)
        fields[key] = Math.min(fields[key], capacity);
    }
    return {
      capacity,
      object: { ...fields, id, systemId },
      ships,
      ...(capacity !== undefined && body !== home
        ? neutralWorld(buildings, ships)
        : { buildings, population: rules.startingCrew, populationCapacity: rules.startingCapacity }),
      ownerId: body === home ? userId : "SYSTEM",
    };
  }
  const members = groups.flatMap(({ systemId, bodies }) => bodies.map((b) => member(b, systemId)));
  const fields = members
    .filter((m) => m.object.type === "ASTEROID")
    .map((m) => {
      const { name, titanium, silicate, isotope, ...field } = deposit(
        Math.random,
        false,
        rules,
        regionStage,
      );
      Object.assign(m.object, { name, titanium, silicate, isotope, regionStage });
      return { id: m.object.id, ...field, expiresAt: idleExpiry(new Date()) };
    });
  await tx.spaceObject.createMany({ data: members.map((m) => m.object) });
  await tx.asteroid.createMany({ data: fields });
  const planets = members.filter((m) => m.object.type === "PLANET");
  const types = Object.values(PlanetType);
  await tx.planet.createMany({
    data: planets.map(({ object, ownerId, capacity, population, populationCapacity }) => ({
      id: object.id,
      ownerId,
      planetType: types[randomInt(types.length)],
      population,
      populationCapacity,
      storageCapacity: capacity,
    })),
  });
  await tx.planetBuilding.createMany({
    data: planets.flatMap((m) => (m.buildings ?? []).map((b) => ({ ...b, planetId: m.object.id }))),
  });
  await tx.planetShip.createMany({
    data: planets.flatMap((m) => (m.ships ?? []).map((s) => ({ ...s, planetId: m.object.id }))),
  });
  await tx.wormhole.createMany({
    data: members
      .filter((m) => m.object.type === "WORMHOLE")
      .map((m) => ({ id: m.object.id, threatLevel: 1, isClosed: false })),
  });
}
