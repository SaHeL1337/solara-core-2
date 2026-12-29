import { expect, it, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { jobService } from "../jobs/job.service";
import { fleetService } from "../fleet/fleet.service";
import { analyze, equipment, minute, total } from "../mining/rules";
import { advanceMining, loadOre } from "../mining/mining.service";
import { maintainFields } from "../mining/spawn";
import { getObjectsInBounds } from "../map/map.service";
import { completePlayerSetup, createUser } from "../users/users.service";
import { admit } from "../bots/scheduler";
import { contestStats } from "../bots/admin";
import { maintainSites, resolveSite, siteDetails } from "./sites";
import { grantFinds } from "./finds";
import { constructionSeconds } from "../buildings/buildings.config.service";
import { getCalcAvailableShips } from "../ships/ships.config.service";
import { ships } from "../../config/balance";

const later = () => new Date(Date.now() + 60 * minute);
async function home() {
  await prisma.user.create({
    data: { id: "pilot", isSetupComplete: true, riftJoinedAt: new Date(), flux: 0 },
  });
  await prisma.spaceObject.create({
    data: {
      id: "home",
      name: "Home",
      type: "PLANET",
      x: 0,
      y: 0,
      planet: {
        create: {
          ownerId: "pilot",
          ships: {
            create: [
              { type: "SCANNER", count: 3 },
              { type: "FIGHTER", count: 30 },
              { type: "MINER", count: 3 },
            ],
          },
        },
      },
    },
  });
}
async function site(kind = "SIGNAL") {
  return prisma.spaceObject.create({
    data: {
      id: "target",
      x: 10,
      y: 1,
      name: kind,
      type: "SITE",
      siteKind: kind,
      siteEnds: later(),
      fighters: kind === "PIRATE" ? 3 : 0,
      titanium: 300,
      silicate: 200,
      isotope: 100,
    },
  });
}
const send = (
  mission: "EXPLORE" | "ATTACK" | "MINE",
  units: Record<string, number>,
  target = "target",
) => fleetService.dispatchFleet("pilot", "home", target, mission, units);
async function arrive(id: string) {
  return prisma.fleetMovement.update({
    where: { id },
    data: { startTime: new Date(Date.now() - minute), arrivalTime: new Date(Date.now() - 100) },
    include: { ships: true },
  });
}
it("pays every crossed threshold, including repeated end stages, regardless of split loads", () => {
  expect(analyze(0, 0, 4999)).toMatchObject({ flux: 0, points: 4999 });
  expect(analyze(0, 4999, 1)).toMatchObject({ flux: 1, target: 10000, points: 0 });
  expect(analyze(0, 0, 95001)).toEqual({ stage: 3, target: 30000, flux: 5, points: 1 });
  expect(equipment(["CARGO_RACKS", "COMPRESSION"]).MINER.capacity).toBe(165);
  expect(constructionSeconds(1000, 40, undefined, true)).toBe(360);
  expect(getCalcAvailableShips(1, ["ASSEMBLY"]).MINER.buildTimeInSeconds).toBe(22);
  expect(ships.MINER.cost).toMatchObject({ titanium: 160, silicate: 110, isotope: 95 });
});
it("awards each mine seam just once and honors reserved storage", async () => {
  await home();
  const finds = [3, 6, 9].map((level) => ({
    ownerId: "pilot",
    planetId: "home",
    type: "TITANIUM_MINE",
    level,
  }));
  await prisma.planet.update({
    where: { id: "home" },
    data: { storageCapacity: 610, marketRoom: { titanium: 100 } },
  });
  await Promise.all([1, 2].map(() => prisma.$transaction((tx) => grantFinds(tx, [...finds]))));
  expect(await prisma.user.findFirst()).toMatchObject({ flux: 2 });
  expect(await prisma.spaceObject.findFirst()).toMatchObject({ titanium: 510 });
  expect(await prisma.message.count()).toBe(3);
  expect(await prisma.frontierReward.findFirst()).toMatchObject({ flux: 2 });
});
it("requires a single researched scanner and resolves a shared signal only once", async () => {
  await home();
  await site();
  await expect(send("ATTACK", { FIGHTER: 1 })).rejects.toThrow();
  await expect(send("EXPLORE", { SCANNER: 1 })).rejects.toThrow(/Prospecting/);
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "PROSPECTING" } });
  await expect(send("EXPLORE", { SCANNER: 2 })).rejects.toThrow();
  const flights = await Promise.all(
    [1, 2].map(async () => arrive((await send("EXPLORE", { SCANNER: 1 })).id)),
  );
  await Promise.all(flights.map((f) => prisma.$transaction((tx) => resolveSite(tx, f, () => 0))));
  expect(await prisma.user.findFirst()).toMatchObject({ flux: 1 });
  expect(await prisma.message.count()).toBe(2);
  expect((await getObjectsInBounds(-20, 20, -20, 20)).map((o) => o.id)).toEqual(["home"]);
});
it("uses ordinary combat and finite cargo, keeps protection, and creates a nearby recoverable wreck", async () => {
  await home();
  const target = await site("PIRATE");
  const n = siteDetails(target)!.suggestion!;
  expect(n).toBeGreaterThan(1);
  await expect(send("ATTACK", { MINER: 1 })).rejects.toThrow();
  await expect(send("EXPLORE", { SCANNER: 1 })).rejects.toThrow();
  for (let i = 0; i < 2; i++) await arrive((await send("ATTACK", { FIGHTER: n })).id);
  await jobService.processFleetMovements();
  expect(await prisma.provocation.count()).toBe(0);
  expect(await prisma.fleetMovement.count({ where: { status: "RETURNING" } })).toBe(2);
  expect(total(loadOre(await prisma.fleetResource.findMany()))).toBe(600);
  expect(await prisma.message.count()).toBe(2);
  const debris = await prisma.spaceObject.findFirstOrThrow({ where: { siteKind: "WRECK" } });
  expect(
    Math.max(Math.abs(debris.x - target.x), Math.abs(debris.y - target.y)),
  ).toBeGreaterThanOrEqual(4);
  expect(total(debris)).toBeLessThan(600);
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "SALVAGE" } });
  const miner = await send("MINE", { MINER: 1 }, debris.id);
  expect(miner.miningRate).toBe(equipment([]).MINER.rate * 1.5);
  await arrive(miner.id);
  await advanceMining(later());
  await maintainFields(later());
  expect(await prisma.spaceObject.count({ where: { type: "ASTEROID" } })).toBe(0);
  await prisma.fleetMovement.update({
    where: { id: miner.id },
    data: { returnArrivalTime: new Date() },
  });
  await jobService.processFleetMovements();
  expect(await contestStats()).toEqual([]); // Temporary sites never inflate asteroid supply.
  await prisma.fleetMovement.update({ where: { id: miner.id }, data: { miningGrade: 1 } });
  expect(await contestStats()).toMatchObject([{ trips: 1, utilization: 100 }]);
});
it("rejects arrivals after expiry and makes a revealed deposit shared and temporary", async () => {
  await home();
  await site();
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "PROSPECTING" } });
  const f = await arrive((await send("EXPLORE", { SCANNER: 1 })).id);
  await prisma.$transaction((tx) => resolveSite(tx, f, () => 0.9));
  await prisma.fleetMovement.update({ where: { id: f.id }, data: { status: "RETURNING" } });
  expect(await prisma.asteroid.count()).toBe(1);
  await prisma.spaceObject.update({ where: { id: "target" }, data: { siteEnds: new Date() } });
  await expect(send("MINE", { MINER: 1 })).rejects.toThrow(/closes/);
  await advanceMining(later());
  await maintainFields(later());
  expect(await prisma.asteroid.count()).toBe(0);
});
it("starts a fresh 150-pilot universe only after human setup and populates sites idempotently", async () => {
  vi.stubEnv("SOLARA_ROSTER", "150");
  vi.stubEnv("SOLARA_BOTS", "1");
  try {
    await createUser("human");
    expect(await admit()).toBe(false);
    await completePlayerSetup("human", "Nova", "Harvester");
    expect(await admit()).toBe(true);
    expect(await prisma.botPilot.count()).toBe(150);
    expect(await prisma.planet.count({ where: { ownerId: { not: "SYSTEM" } } })).toBe(151);
    await maintainSites();
    const sites = await prisma.spaceObject.findMany({ where: { type: "SITE" } });
    expect(sites.length).toBeGreaterThan(30);
    const positions = await prisma.spaceObject.findMany({ select: { id: true, x: true, y: true } });
    expect(
      sites.every((site) =>
        positions.every(
          (o) => o.id === site.id || Math.max(Math.abs(o.x - site.x), Math.abs(o.y - site.y)) >= 4,
        ),
      ),
    ).toBe(true);
    await maintainSites();
    expect(await prisma.spaceObject.count({ where: { type: "SITE" } })).toBe(sites.length);
    expect(await admit()).toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
}, 65000);