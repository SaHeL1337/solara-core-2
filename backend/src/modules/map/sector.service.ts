import { rules } from "../../config/balance";
import { deposit, idleExpiry } from "../mining/rules";
import { randomInt, randomUUID } from "node:crypto";
import { PlanetType, Prisma } from "../../generated/prisma";
import { generateSector, type Body } from "./map.generator";
import { storageCapacity } from "../buildings/buildings.config.service";

// Signup, respawn and legacy indexing all allocate coordinates under the same transaction lock.
export async function lockGalaxy(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(739242)`;
}

export async function createSector(tx: Prisma.TransactionClient, userId: string) {
  const existing = await tx.spaceObject.findMany({ select: { x: true, y: true } });
  const stars = await tx.spaceObject.findMany({ where: { type: "STAR" }, select: { name: true } });
  const { home, systems, deepSpace } = generateSector(
    existing,
    userId,
    new Set(stars.map((s) => s.name)),
  );
  const primaries = systems.map((s) => ({ id: randomUUID(), ...s.star }));
  await tx.spaceObject.createMany({ data: primaries });
  await tx.solarSystem.createMany({
    data: systems.map((s, i) => ({ id: primaries[i].id, stellarClass: s.stellarClass })),
  });

  function member(body: Body, systemId: string | null) {
    const { ships, buildings, ...fields } = body;
    const id = randomUUID();
    return {
      object: { ...fields, id, systemId },
      ships,
      buildings,
      ownerId: body === home ? userId : "SYSTEM",
    };
  }
  const members = systems.flatMap((s, i) => s.members.map((b) => member(b, primaries[i].id)));
  members.push(...deepSpace.map((b) => member(b, null)));
  const fields = members
    .filter((m) => m.object.type === "ASTEROID")
    .map((m) => {
      const { name, titanium, silicate, isotope, ...field } = deposit();
      Object.assign(m.object, { name, titanium, silicate, isotope });
      return { id: m.object.id, ...field, expiresAt: idleExpiry(new Date()) };
    });
  await tx.spaceObject.createMany({ data: members.map((m) => m.object) });
  await tx.asteroid.createMany({ data: fields });
  const planets = members.filter((m) => m.object.type === "PLANET");
  const types = Object.values(PlanetType);
  await tx.planet.createMany({
    data: planets.map(({ object, ownerId, buildings }) => ({
      id: object.id,
      ownerId,
      planetType: types[randomInt(types.length)],
      population: ownerId === userId ? rules.startingCrew : 500,
      populationCapacity: ownerId === userId ? rules.startingCapacity : 1000,
      storageCapacity: storageCapacity(buildings?.find((b) => b.type === "STORAGE")?.level ?? 0),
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
