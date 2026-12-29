import { fleetService } from "../fleet/fleet.service";
import { jobService } from "../jobs/job.service";
import request from "supertest";
import app from "../../app";
import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { conquestForecast } from "./progress";
import { conquestService } from "./conquest.service";
import { getUserState } from "../users/users.service";

const lastTickAt = new Date("2026-01-01T10:00:00Z");
const now = new Date("2026-01-01T10:03:00Z");
const siege = { conquestPoints: 95, conquestPointsRequired: 100, lastTickAt };

it("waits for the next update even when the remaining points take only seconds", () => {
  const result = conquestForecast({ ...siege, conquestPoints: 99.9 }, 100, now);
  expect(result.progress).toBe(99);
  expect(result.estimatedMinutesRemaining).toBe(2);
  expect(result.resolutionAt).toEqual(result.nextTickAt);
  expect(conquestForecast({ ...siege, conquestPoints: 94 }, 10, now).estimatedMinutesRemaining).toBe(7);
});

it("scales decay with the goal and only abandons below zero", () => {
  const result = conquestForecast({ ...siege, conquestPoints: 10, conquestPointsRequired: 200 }, 9, now);
  expect(result.nextChange).toBe(-10);
  expect(result.resolutionAt).toEqual(new Date("2026-01-01T10:10:00Z"));
});

it("forecasts an automatic volley and applies it before awarding control", async () => {
  const owner = "test-user-buildings"; // Test middleware identity
  await prisma.user.createMany({
    data: [
      { id: owner, displayName: "Orion" },
      { id: "leader", displayName: "Nova" },
    ],
  });
  await prisma.spaceObject.create({
    data: {
      id: "world",
      name: "World",
      type: "PLANET",
      planet: {
        create: { ownerId: owner, buildings: { create: { type: "PLANETARY_DEFENSE", level: 1 } } },
      },
      conquest: { create: { initiatorId: "leader", conquestPointsRequired: 100, conquestPoints: 40 } },
      incomingFleets: {
        create: {
          userId: "leader",
          missionType: "HOLD",
          status: "HOLDING",
          arrivalTime: now,
          ships: { create: { type: "FIGHTER", count: 14 } },
        },
      },
    },
  });
  expect((await getUserState(owner))?.planets[0]?.conquest?.progress).toBe(40);
  expect(await conquestService.getActiveConquests(owner)).toMatchObject([
    { nextChange: -5, afterVolley: 4, initiatorName: "Nova" },
  ]);
  await tick("world");
  const status = (await request(app).get("/api/conquest/status/world").expect(200)).body.data;
  expect(status).toMatchObject({ totalHoldingPopulation: 4, nextChange: -5, ownerName: "Orion" });
  expect(status.progress).toBe(35);
});

it("keeps the same planet type from first settlement through a second conquest", async () => {
  const player = "test-user-buildings";
  await prisma.user.createMany({ data: [{ id: "SYSTEM" }, { id: player }, { id: "rival" }] });
  const world = await prisma.spaceObject.create({
    data: {
      type: "PLANET",
      name: "Aster",
      x: 13,
      y: 8,
      planet: { create: { ownerId: "SYSTEM", planetType: "RINGED" } },
    },
  });
  async function checkMap(owner: string) {
    const result = await request(app).get("/api/map/objects?minX=10&maxX=20&minY=5&maxY=10").expect(200);
    expect(result.body.data).toMatchObject([{ id: world.id, owner, planetType: "RINGED" }]);
  }
  await checkMap("SYSTEM");
  for (const initiatorId of [player, "rival"]) {
    const siege = {
      initiatorId,
      conquestPointsRequired: 100,
      conquestPoints: 99,
      lastTickAt: new Date(Date.now() - 360000),
      isActive: true,
    };
    await prisma.conquest.upsert({
      where: { spaceObjectId: world.id },
      create: { ...siege, spaceObjectId: world.id },
      update: siege,
    });
    await prisma.fleetMovement.create({
      data: {
        userId: initiatorId,
        missionType: "HOLD",
        targetId: world.id,
        status: "HOLDING",
        arrivalTime: new Date(),
        ships: { create: { type: "FIGHTER", count: 12 } },
      },
    });
    expect((await conquestService.getConquestStatus(world.id, player))?.planetType).toBe("RINGED");
    await jobService.processConquestTicks();
    await checkMap(initiatorId);
    expect((await getUserState(initiatorId))?.planets[0]?.planetType).toBe("RINGED");
  }
});

async function tick(id: string) {
  await prisma.conquest.update({
    where: { spaceObjectId: id },
    data: { lastTickAt: new Date(Date.now() - 301000) },
  });
  await jobService.processConquestTicks();
}
async function setup(owner = "b") {
  await prisma.user.createMany({ data: ["a", "b", "SYSTEM", "friend"].map((id) => ({ id, colonyLicenses: 3, isSetupComplete: true, riftJoinedAt: new Date(0) })) });
  for (const [id, ownerId] of [
    ["home", "a"],
    ["world", owner],
    ["reserve", "b"],
    ["ally", "friend"],
  ]) {
    await prisma.spaceObject.create({
      data: {
        id,
        name: id,
        type: "PLANET",
        x: 10,
        y: 15,
        planet: {
          create: {
            ownerId,
            populationCapacity: 1000,
            ships: {
              create: [
                { type: "COLONY_SHIP", count: id === "world" ? 0 : 1 },
                { type: "FIGHTER", count: id === "world" ? 0 : 200 },
              ],
            },
          },
        },
      },
    });
  }
}
async function send(
  user: string,
  from: string,
  mission: "CONQUER" | "SUPPORT" | "HOLD" | "ATTACK",
  count: number,
) {
  const f = await fleetService.dispatchFleet(user, from, "world", mission, {
    FIGHTER: count,
    COLONY_SHIP: mission === "CONQUER" ? 1 : 0,
  });
  await jobService.processFleetMovements();
  return prisma.fleetMovement.findUniqueOrThrow({ where: { id: f.id }, include: { ships: true } });
}
it("warns defenders at launch and gives escorted colony ships the full 15 minute flight", async () => {
  await setup();
  await prisma.spaceObject.update({ where: { id: "world" }, data: { x: 22 } });
  const raid = await send("a", "home", "ATTACK", 10);
  const conquest = await send("a", "home", "CONQUER", 10);
  expect(+raid.arrivalTime - +raid.startTime).toBe(8 * 60000);
  expect(+conquest.arrivalTime - +conquest.startTime).toBe(15 * 60000);
  const incoming = await fleetService.incoming("b");
  expect(incoming.map((f) => f.arrivalTime)).toEqual([raid.arrivalTime, conquest.arrivalTime]);
});

it("settles an empty world in one tick with no escort and no ship transfer", async () => {
  await setup("SYSTEM");
  await send("a", "home", "CONQUER", 0);
  await tick("world");
  expect(await prisma.planet.findUnique({ where: { id: "world" } })).toMatchObject({ ownerId: "a" });
  expect(await prisma.planetShip.count({ where: { planetId: "world" } })).toBe(0);
  expect((await prisma.planet.findUniqueOrThrow({ where: { id: "home" } })).population).toBe(50);
});
it("pauses construction, protects the colony ship and lets relief fight only occupiers", async () => {
  await setup();
  await prisma.planetShip.updateMany({
    where: { planetId: "world", type: "FIGHTER" },
    data: { count: 5 },
  });
  const q = await prisma.shipQueue.create({
    data: {
      planetId: "world",
      shipType: "FIGHTER",
      status: "BUILDING",
      quantity: 2,
      durationSec: 100,
      position: 0,
      costTitanium: 1,
      costIsotope: 1,
      costSilicate: 1,
      startedAt: new Date(),
    },
  });
  await expect(send("a", "home", "CONQUER", 9)).rejects.toThrow();
  await expect(send("a", "home", "HOLD", 20)).rejects.toThrow();
  expect((await send("a", "home", "CONQUER", 25)).status).toBe("HOLDING");
  const order = () => prisma.shipQueue.findUniqueOrThrow({ where: { id: q.id } });
  expect((await order()).pausedAt).toBeTruthy();
  await expect(send("b", "reserve", "HOLD", 20)).rejects.toThrow();
  await expect(send("friend", "ally", "ATTACK", 20)).rejects.toThrow();
  await send("friend", "ally", "HOLD", 10);
  await send("b", "reserve", "SUPPORT", 100);
  expect((await order()).pausedAt).toBeNull();
  expect(await conquestService.getConquestStatus("world", "b")).toBeNull();
  expect(await prisma.planetShip.count({ where: { planetId: "world", count: { gt: 0 } } })).toBe(0);
});
it("keeps a guard separate from the garrison and returns it after 30 minutes", async () => {
  await setup();
  const guard = await send("b", "reserve", "SUPPORT", 30);
  expect(guard.guardUntil).toBeTruthy();
  await send("a", "home", "ATTACK", 1);
  expect(await prisma.planetShip.count({ where: { planetId: "world", count: { gt: 0 } } })).toBe(0);
  await prisma.fleetMovement.update({ where: { id: guard.id }, data: { guardUntil: new Date(0) } });
  await jobService.processFleetMovements();
  expect((await prisma.fleetMovement.findUniqueOrThrow({ where: { id: guard.id } })).status).not.toBe(
    "HOLDING",
  );
});
it("destroys ships on missions when their home is captured", async () => {
  await setup();
  await send("a", "home", "CONQUER", 100);
  const away = await prisma.fleetMovement.create({
    data: {
      originId: "world",
      userId: "b",
      targetId: "reserve",
      status: "HOLDING",
      missionType: "SUPPORT",
      arrivalTime: new Date(),
      ships: { create: { type: "FIGHTER", count: 12 } },
    },
  });
  for (let i = 0; i < 6; i++) await tick("world");
  expect(
    await prisma.fleetMovement.findUnique({ where: { id: away.id }, include: { ships: true } }),
  ).toMatchObject({ status: "COMPLETED", ships: [] });
  expect(await prisma.planet.findUnique({ where: { id: "world" } })).toMatchObject({ ownerId: "a" });
});

it("shows only the defender an inbound threat and doubles the last planet timer", async () => {
  await setup();
  await prisma.planet.update({ where: { id: "reserve" }, data: { ownerId: "friend" } });
  const f = await fleetService.dispatchFleet("a", "home", "world", "CONQUER", {
    FIGHTER: 100,
    COLONY_SHIP: 1,
  });
  expect(await fleetService.incoming("b")).toMatchObject([{ id: f.id, missionType: "CONQUER" }]);
  expect(await fleetService.incoming("friend")).toHaveLength(0);
  await jobService.processFleetMovements();
  const active = await conquestService.getConquestStatus("world", "b");
  expect(active).toMatchObject({ lastStand: true, estimatedMinutesRemaining: 60 });
  await expect(conquestService.withdraw("a", "world", "wrong")).rejects.toThrow();
  await conquestService.withdraw("a", "world", active!.id);
  expect(await conquestService.getConquestStatus("world", "b")).toBeNull();
});
it("returns late relief without attacking the former occupier or looting", async () => {
  await setup();
  const opening = await send("a", "home", "CONQUER", 30);
  const relief = await fleetService.dispatchFleet("friend", "ally", "world", "SUPPORT", { FIGHTER: 50 });
  await conquestService.withdraw("a", "world", opening.siegeId!);
  await jobService.processFleetMovements();
  await jobService.processFleetMovements();
  expect(
    await prisma.planetShip.findUnique({
      where: { planetId_type: { planetId: "ally", type: "FIGHTER" } },
    }),
  ).toMatchObject({ count: 200 });
  expect(await prisma.fleetResource.count({ where: { fleetMovementId: relief.id } })).toBe(0);
});
it("rejects civilians and duplicate colony ships and keeps temporary guards at their origin for housing", async () => {
  await setup();
  await expect(
    fleetService.dispatchFleet("a", "home", "world", "CONQUER", {
      FIGHTER: 10,
      SCANNER: 1,
      COLONY_SHIP: 1,
    }),
  ).rejects.toThrow("military");
  await expect(
    fleetService.dispatchFleet("a", "home", "world", "CONQUER", { FIGHTER: 10, COLONY_SHIP: 2 }),
  ).rejects.toThrow("exactly one");
  await send("b", "reserve", "SUPPORT", 30);
  expect(await prisma.planet.findUnique({ where: { id: "reserve" } })).toMatchObject({ population: 0 });
  await send("a", "home", "ATTACK", 100);
  expect(await prisma.planet.findUnique({ where: { id: "reserve" } })).toMatchObject({ population: 30 });
  expect(await prisma.planet.findUnique({ where: { id: "world" } })).toMatchObject({ population: 0 });
});

it("separates threats from outgoing operations and hides probe identity", async () => {
  await setup();
  const { defenseAlerts } = await import("../fleet/alerts");
  const probe = await prisma.fleetMovement.create({
    data: {
      targetId: "world",
      originId: "ally",
      userId: "friend",
      targetOwner: "b",
      missionType: "SCAN",
      status: "EN_ROUTE",
      operateAt: new Date(),
      arrivalTime: new Date(Date.now() + 60000),
      ships: { create: { type: "SCANNER", count: 12 } },
    },
  });
  await send("b", "reserve", "SUPPORT", 10);
  const info = await defenseAlerts("b");
  expect(info.incoming).toHaveLength(1);
  expect(info.incoming[0]).toMatchObject({
    missionType: "SCAN",
    commander: null,
    target: { name: "world" },
  });
  for (const key of ["user", "userId", "origin", "originId", "ships"])
    expect(info.incoming[0]).not.toHaveProperty(key);
  expect((await defenseAlerts("friend")).incoming).toHaveLength(0);
  await prisma.fleetMovement.update({ where: { id: probe.id }, data: { status: "OPERATING" } });
  await send("a", "home", "CONQUER", 100);
  expect(await defenseAlerts("b")).toMatchObject({
    sieges: [{ spaceObjectId: "world" }],
    operations: [],
    incoming: [{ missionType: "SCAN" }],
  });
  expect(await defenseAlerts("a")).toMatchObject({
    sieges: [],
    operations: [{ spaceObjectId: "world" }],
  });
  await prisma.fleetMovement.update({ where: { id: probe.id }, data: { status: "RETURNING" } });
  expect((await defenseAlerts("b")).incoming).toHaveLength(0);
});

it("keeps a short raid visible only to its defender until the report is read", async () => {
  await setup();
  await send("a", "home", "ATTACK", 10);
  const { defenseAlerts } = await import("../fleet/alerts");
  expect((await defenseAlerts("b")).recent?.title).toContain("world");
  expect((await defenseAlerts("a")).recent).toBeNull();
  await prisma.message.updateMany({ where: { recipientId: "b" }, data: { isRead: true } });
  expect((await defenseAlerts("b")).recent).toBeNull();
});
