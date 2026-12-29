import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { seedNpcs, distribute } from "./seed";
import { fleetService } from "../fleet/fleet.service";
import { jobService } from "../jobs/job.service";
import { conquestService } from "../conquest/conquest.service";
import { getObjectsInBounds } from "../map/map.service";

it("mixes small colonies and regional empires across systems", () => {
  const worlds = Array.from({ length: 447 }, (_, i) => ({
    id: String(i),
    systemId: String(Math.floor(i / 4)),
    x: i,
    y: 0,
  }));
  const plan = distribute(worlds, [worlds[0]], 224);
  expect(plan.filter((p) => p.ids.length === 1)).toHaveLength(3);
  expect(new Set(plan.flatMap((p) => p.ids)).size).toBe(224);
  expect(plan.some((p) => p.ids.length >= 10)).toBe(true);
});
it("seeds once, skips human holdings, missions and settlements, and uses player conquest rules", async () => {
  await prisma.user.createMany({ data: [{ id: "SYSTEM" }, { id: "human", colonyLicenses: 3 }] });
  for (let i = 0; i < 10; i++) {
    await prisma.spaceObject.create({
      data: {
        id: String(i),
        name: "Planet " + i,
        type: "PLANET",
        x: i,
        y: 0,
        planet: { create: { ownerId: i ? "SYSTEM" : "human" } },
      },
    });
  }
  await prisma.conquest.create({
    data: { spaceObjectId: "1", initiatorId: "human", conquestPointsRequired: 100 },
  });
  await prisma.fleetMovement.create({
    data: {
      originId: "0",
      targetId: "2",
      userId: "human",
      missionType: "ATTACK",
      arrivalTime: new Date(Date.now() + 60000),
    },
  });
  expect(await seedNpcs()).toHaveLength(5);
  expect(await seedNpcs()).toEqual([]);
  await prisma.user.updateMany({where:{isNpc:true},data:{riftJoinedAt:new Date(0)}});
  const worlds = await getObjectsInBounds(0, 10, 0, 10, "human");
  expect(worlds.filter((w) => w.planet?.owner.isNpc)).toHaveLength(5);
  for (const id of ["0", "1", "2"])
    expect(worlds.find((w) => w.id === id)?.planet?.ownerId).toBe(id === "0" ? "human" : "SYSTEM");
  const first = worlds.find((w) => w.planet?.owner.isNpc)!;
  await prisma.planetShip.createMany({
    data: [
      { planetId: "0", type: "COLONY_SHIP", count: 1 },
      { planetId: "0", type: "FIGHTER", count: 10 },
    ],
  });
  await expect(
    fleetService.dispatchFleet("human", "0", first.id, "CONQUER", { COLONY_SHIP: 1 }),
  ).rejects.toThrow("10 military");
  const f = await fleetService.dispatchFleet("human", "0", first.id, "CONQUER", {
    COLONY_SHIP: 1,
    FIGHTER: 10,
  });
  await prisma.fleetMovement.update({ where: { id: f.id }, data: { arrivalTime: new Date() } });
  await jobService.processFleetMovements();
  expect(await conquestService.getConquestStatus(first.id, "human")).toMatchObject({
    colonizing: false,
    lastStand: true,
  });
});
