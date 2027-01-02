import { fleetService } from "../fleet/fleet.service";
import { jobService } from "../jobs/job.service";
import request from "supertest";
import app from "../../app";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { conquestForecast } from "./progress";
import { conquestService } from "./conquest.service";
import { getUserState } from "../users/users.service";
import { profileKey } from "../users/names";
import { resolveBattle } from "../combat/engine";

beforeEach(() => {
  const day = new Date();
  day.setUTCHours(12, 0, 0, 0);
  vi.setSystemTime(day);
});
afterEach(() => { vi.useRealTimers(); });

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
          ships: { create: { type: "FIGHTER", count: 11 } },
        },
      },
    },
  });
  expect((await getUserState(owner))?.planets[0]?.conquest?.progress).toBe(40);
  expect(await conquestService.getActiveConquests(owner)).toMatchObject([
    { nextChange: -5, afterVolley: 9, defenseLevel: 1, initiatorName: "Nova" },
  ]);
  await tick("world");
  const status = (await request(app).get("/api/conquest/status/world").expect(200)).body.data;
  expect(status).toMatchObject({ totalHoldingPopulation: 9, nextChange: -5, defenseLevel: 1, ownerName: "Orion" });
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

it("settles an empty world at night in one tick with no escort and no ship transfer", async () => {
  vi.setSystemTime(new Date("2027-01-02T03:00:00Z"));
  await setup("SYSTEM");
  await prisma.planetBuilding.createMany({
    data:["TITANIUM_MINE","SILICATE_MINE","ISOTOPE_COLLECTOR"].map(type=>({type,level:1,planetId:"world"}))
  });
  await send("a", "home", "CONQUER", 0);
  expect(await prisma.scanReport.count()).toBe(0);
  await tick("world");
  expect(await prisma.planet.findUnique({ where: { id: "world" } })).toMatchObject({
    ownerId:"a", population:482, populationCapacity:500
  });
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
  expect(await prisma.chronicle.findMany()).toMatchObject([{ kind: "siege", publish: null }]);
  await expect(send("b", "reserve", "HOLD", 20)).rejects.toThrow();
  await expect(send("friend", "ally", "ATTACK", 20)).rejects.toThrow();
  await send("friend", "ally", "HOLD", 10);
  await send("b", "reserve", "SUPPORT", 100);
  expect((await order()).pausedAt).toBeNull();
  expect(await prisma.scanReport.findMany()).toMatchObject([
    { userId: "a", planetId: "world", data: { probeAt: null, ownerId: "b", buildings: [] } },
  ]);
  expect(await prisma.chronicle.findMany()).toMatchObject([
    { kind: "siege", waves: 3, outcome: "relieved", publish: expect.any(Date) },
  ]);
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
  const fall = await prisma.chronicle.findFirstOrThrow();
  expect(fall.outcome).toBe("captured");
  expect(fall.defenseLoss).toBeGreaterThanOrEqual(12 * 470);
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
  for (const type of ["MINER", "EXCAVATOR", "SCANNER", "COLONY_SHIP"]) {
    await expect(
      fleetService.dispatchFleet("a", "home", "world", "ATTACK", { FIGHTER: 5, [type]: 1 }),
    ).rejects.toThrow("military");
  }
  expect(await prisma.fleetMovement.count()).toBe(0);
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

async function battles() {
  const inbox = await prisma.message.findMany({ where: { tags: { has: "combat" } } });
  return inbox.map((m) => ({ recipient: m.recipientId, tags: m.tags, report: JSON.parse(m.body) }));
}

it("reports the raid once per side, combines guard ships, and uses the recipient's outcome", async () => {
  await setup();
  await prisma.user.update({ where: { id: "a" }, data: { displayName: "Ares" } });
  await prisma.planetShip.updateMany({ where: { planetId: "world", type: "FIGHTER" }, data: { count: 8 } });
  await send("b", "reserve", "SUPPORT", 30);
  await send("a", "home", "ATTACK", 1);
  await jobService.processFleetMovements();
  const messages = await battles();
  expect(messages).toHaveLength(2);
  expect(messages.find((m) => m.recipient === "a")?.tags).toContain("defeat");
  expect(messages.find((m) => m.recipient === "b")?.tags).toContain("victory");
  for (const { report } of messages) {
    expect(report).toMatchObject({
      type: "COMBAT_REPORT",
      target: { name: "world", x: 10, y: 15 },
      origin: { name: "home", x: 10, y: 15 },
      attacker: { name: "Ares", key: profileKey("a") },
      defender: { key: profileKey("b") },
      defenderShipsBefore: [{ type: "FIGHTER", count: 38 }],
      attackerShipsAfter: { FIGHTER: 0 },
      attackerWon: false,
    });
    expect(report.target).not.toHaveProperty("planet");
    expect(report.origin).not.toHaveProperty("titanium");
  }
});

it("reports an unopposed raid only to its pilot and accounts for cargo overflow on return", async () => {
  await setup("SYSTEM");
  await prisma.spaceObject.update({ where: { id: "home" }, data: { titanium: 5000 } });
  await prisma.planet.update({ where: { id: "home" }, data: { storageCapacity: 5000 } });
  await prisma.spaceObject.update({ where: { id: "world" }, data: { titanium: 300 } });
  await send("a", "home", "ATTACK", 100);
  await jobService.processFleetMovements();
  const messages = await battles();
  expect(messages).toHaveLength(2);
  expect(messages.every((m) => m.recipient === "a")).toBe(true);
  const report = messages.find((m) => m.report.type === "COMBAT_REPORT")!.report;
  expect(report).toMatchObject({ attackerWon: true, isAttacker: true, defenderShipsBefore: [] });
  expect(report.defender).toBeUndefined();
  expect(report.lootedResources.titanium).toBeGreaterThan(0);
  expect(messages.find((m) => m.report.type === "RAID_RETURN")!.report).toMatchObject({
    origin: { name: "world" }, target: { name: "home" },
    received: { titanium: 0 }, lost: { titanium: report.lootedResources.titanium },
  });
});

it("reports repelled invasions as battles without opening a siege", async () => {
  await setup();
  await send("b", "reserve", "SUPPORT", 100);
  await send("a", "home", "CONQUER", 10);
  const messages = await battles();
  expect(messages).toHaveLength(2);
  for (const { report } of messages) expect(report).toMatchObject({
    missionType: "CONQUER", attackerWon: false, ended: true, attackerShipsAfter: { COLONY_SHIP: 0 },
  });
});

it("includes occupiers, helpers and owners on both relief outcomes without duplicate end notices", async () => {
  await setup();
  await send("a", "home", "CONQUER", 35);
  expect(await battles()).toHaveLength(2);
  await send("friend", "ally", "SUPPORT", 1);
  const first = (await battles()).filter((m) => m.report.missionType === "SUPPORT");
  expect(first.map((m) => m.recipient).sort()).toEqual(["a", "b", "friend"]);
  expect(first.find((m) => m.recipient === "b")?.report).toMatchObject({
    attackerWon: false, isAttacker: true, owner: { key: profileKey("b") }, ended: false,
  });
  await send("friend", "ally", "HOLD", 10);
  const count = await prisma.message.count();
  await send("b", "reserve", "SUPPORT", 150);
  expect(await prisma.message.count()).toBe(count + 3);
  const last = (await battles()).filter((m) => m.report.missionType === "SUPPORT" && m.report.ended);
  expect(last.map((m) => m.recipient).sort()).toEqual(["a", "b", "friend"]);
  expect(last.find((m) => m.recipient === "friend")?.report).toMatchObject({
    attackerWon: true, isAttacker: false, helpers: [{ key: profileKey("friend") }],
  });
});

it("returns a stale raid with a cancellation receipt instead of a battle", async () => {
  await setup();
  await fleetService.dispatchFleet("a", "home", "world", "ATTACK", { FIGHTER: 10 });
  await prisma.planet.update({ where: { id: "world" }, data: { ownerId: "friend" } });
  await jobService.processFleetMovements();
  const inbox = await prisma.message.findMany();
  expect(inbox).toHaveLength(1);
  expect(inbox[0]).toMatchObject({ recipientId: "a", category: "ATTACK", title: expect.stringMatching(/cancelled/) });
  expect(JSON.parse(inbox[0].body)).toMatchObject({ target: { name: "world" }, origin: { name: "home" } });
  expect(await battles()).toHaveLength(0);
});

it("notifies both commanders once when allied wings withdraw from a siege", async () => {
  await setup();
  const launch = await send("a", "home", "CONQUER", 20);
  await send("friend", "ally", "HOLD", 10);
  await send("friend", "ally", "HOLD", 15);
  await conquestService.withdraw("friend", "world", launch.siegeId!);
  const notices = await prisma.message.findMany({ where: { title: { contains: "withdrew" } } });
  expect(notices.map((m) => m.recipientId).sort()).toEqual(["a", "b"]);
  for (const m of notices)
    expect(JSON.parse(m.body).helpers).toMatchObject([{ key: profileKey("friend") }]);
});

it("applies the defense bonus and charges actual guard losses to the launch planet", async () => {
  await setup();
  await prisma.planetBuilding.create({
    data: { planetId: "world", type: "PLANETARY_DEFENSE", level: 20 },
  });
  await prisma.planetShip.updateMany({
    where: { planetId: "world", type: "FIGHTER" },
    data: { count: 8 },
  });
  const guard = await send("b", "reserve", "SUPPORT", 30);
  const fighters = (count: number) => ({ type: "FIGHTER", count });
  const result = resolveBattle([fighters(2)], [fighters(8), fighters(30)], 20);
  await send("a", "home", "ATTACK", 2);
  const report = (await battles()).find((m) => m.recipient === "b")!.report;
  expect(report).toMatchObject({
    defenseLevel: 20,
    defensePercent: 30,
    totalDefenderDefense: 494,
    attackerWon: false,
    defenderShipsAfter: result.defenderRemaining,
  });
  const [local, visiting] = result.defenderSurvivors;
  expect(
    await prisma.planetShip.findFirst({ where: { planetId: "world", type: "FIGHTER" } }),
  ).toMatchObject({ count: local });
  expect(
    await prisma.fleetShip.findFirst({ where: { fleetMovementId: guard.id, type: "FIGHTER" } }),
  ).toMatchObject({ count: visiting });
  expect((await prisma.planet.findUniqueOrThrow({ where: { id: "world" } })).population).toBe(
    8 - local,
  );
  expect((await prisma.planet.findUniqueOrThrow({ where: { id: "reserve" } })).population).toBe(
    30 - visiting,
  );
});

it("keeps shielded stock on a neutral planet and awards the exact exposed cargo", async () => {
  await setup("SYSTEM");
  await prisma.planetBuilding.createMany({
    data: [
      { planetId: "world", type: "SHIELD_GENERATOR", level: 25 },
      { planetId: "world", type: "PLANETARY_DEFENSE", level: 20 },
    ],
  });
  await prisma.spaceObject.update({
    where: { id: "world" },
    data: { titanium: 1000, silicate: 500, isotope: 41 },
  });
  const fleet = await send("a", "home", "ATTACK", 100);
  const report = (await battles())[0].report;
  expect(report).toMatchObject({
    shieldLevel: 25,
    defenseLevel: 0,
    lootedResources: { titanium: 750, silicate: 375, isotope: 30 },
  });
  expect(await prisma.spaceObject.findUnique({ where: { id: "world" } })).toMatchObject({
    titanium: 250,
    silicate: 125,
    isotope: 11,
  });
  await jobService.processFleetMovements();
  const intel = await prisma.scanReport.findMany();
  expect(intel).toMatchObject([{
    userId: "a", planetId: "world",
    data: {
      ownerId: "SYSTEM", probeAt: null,
      resources: { titanium: 250, silicate: 125, isotope: 11 },
      buildings: expect.arrayContaining([
        { type: "SHIELD_GENERATOR", level: 25 }, { type: "PLANETARY_DEFENSE", level: 20 },
      ]),
    },
  }]);
  expect(intel[0].data).not.toHaveProperty("shipsOnPlanet");
  expect(intel[0].data).not.toHaveProperty("resistance");
  expect(await prisma.message.count({ where: { tags: { has: "scan" } } })).toBe(0);
  expect(report).not.toHaveProperty("buildings");
  const cargo = await prisma.fleetResource.findMany({ where: { fleetMovementId: fleet.id } });
  expect(Object.fromEntries(cargo.map((r) => [r.type.toLowerCase(), r.amount]))).toEqual(
    report.lootedResources,
  );
});

it("does not start a siege when a tied invasion destroys the whole landing force", async () => {
  await setup();
  await prisma.planetShip.updateMany({
    where: { planetId: "world", type: "FIGHTER" },
    data: { count: 60 },
  });
  const invasion = await send("a", "home", "CONQUER", 10);
  expect(invasion.status).toBe("COMPLETED");
  expect(await prisma.scanReport.count()).toBe(0);
  expect(invasion.ships.every((s) => !s.count)).toBe(true);
  expect(await prisma.conquest.count()).toBe(0);
  expect(await prisma.planetShip.count({ where: { planetId: "world", count: { gt: 0 } } })).toBe(0);
  const reports = await battles();
  expect(reports).toHaveLength(2);
  for (const { report, tags } of reports) {
    expect(report).toMatchObject({ draw: true, attackerWon: false, ended: true });
    expect(tags).toContain("draw");
    expect(tags).not.toContain("victory");
  }
});

it("ends a tied relief battle without boosting occupiers or returning destroyed ships", async () => {
  await setup();
  await prisma.planetBuilding.create({
    data: { planetId: "world", type: "PLANETARY_DEFENSE", level: 20 },
  });
  await send("a", "home", "CONQUER", 60);
  await send("b", "reserve", "SUPPORT", 10);
  expect(await prisma.conquest.count({ where: { isActive: true } })).toBe(0);
  expect(await prisma.conquest.findFirst()).toMatchObject({ losses: 60, defenseCarry: 0 });
  expect(await prisma.fleetMovement.count({ where: { status: "COMPLETED" } })).toBe(2);
  expect(await prisma.fleetShip.count({ where: { count: { gt: 0 } } })).toBe(0);
  const reports = (await battles()).filter((m) => m.report.missionType === "SUPPORT");
  expect(reports).toHaveLength(2);
  for (const { report } of reports) {
    expect(report).toMatchObject({ draw: true, ended: true, ratio: 1 });
    expect(report.defenseLevel).toBeUndefined();
  }
});

it("returns a legacy mixed raid without losing civilians or letting them carry loot", async () => {
  await setup();
  const fleet = await fleetService.dispatchFleet("a", "home", "world", "ATTACK", { FIGHTER: 5 });
  await prisma.fleetShip.create({ data: { fleetMovementId: fleet.id, type: "MINER", count: 7 } });
  await jobService.processFleetMovements();
  await jobService.processFleetMovements();
  expect(await battles()).toHaveLength(0);
  expect(await prisma.fleetResource.count()).toBe(0);
  const notice = await prisma.message.findFirstOrThrow({ where: { recipientId: "a" } });
  expect(JSON.parse(notice.body).message).toContain("military ships");
  expect(
    await prisma.planetShip.findFirst({ where: { planetId: "home", type: "MINER" } }),
  ).toMatchObject({ count: 7 });
  expect(
    await prisma.planetShip.findFirst({ where: { planetId: "home", type: "FIGHTER" } }),
  ).toMatchObject({ count: 200 });
});

it("carries partial battery damage into the next heavy ship volley and its forecast", async () => {
  await setup();
  await prisma.planetBuilding.create({
    data: { planetId: "world", type: "PLANETARY_DEFENSE", level: 1 },
  });
  await prisma.planetShip.create({ data: { planetId: "home", type: "BATTLESHIP", count: 5 } });
  await fleetService.dispatchFleet("a", "home", "world", "CONQUER", {
    BATTLESHIP: 5,
    COLONY_SHIP: 1,
  });
  await jobService.processFleetMovements();
  const status = () => conquestService.getConquestStatus("world", "a");
  expect(await status()).toMatchObject({
    defenseCarry: 0,
    afterVolley: 20,
    totalHoldingPopulation: 20,
  });
  await tick("world");
  expect(await status()).toMatchObject({
    defenseCarry: 2,
    afterVolley: 16,
    totalHoldingPopulation: 20,
  });
  await tick("world");
  expect(await status()).toMatchObject({ defenseCarry: 0, totalHoldingPopulation: 16, losses: 1 });
  expect(await prisma.planet.findUnique({ where: { id: "home" } })).toMatchObject({
    population: 54,
  });
});

it("settles a delayed raid by impact time and records the bonus on both reports", async () => {
  await setup();
  vi.setSystemTime(new Date("2027-01-02T07:59:59Z"));
  await prisma.planetShip.updateMany({where:{planetId:"world",type:"FIGHTER"},data:{count:60}});
  await fleetService.dispatchFleet("a","home","world","ATTACK",{FIGHTER:15});
  vi.setSystemTime(new Date("2027-01-02T08:00:01Z"));
  await jobService.processFleetMovements();
  const reports = await battles();
  expect(reports).toHaveLength(2);
  expect(await prisma.scanReport.count()).toBe(0);
  for (const {report} of reports) expect(report).toMatchObject({
    nightDefense:true,totalDefenderDefense:1200,attackerWon:false
  });
});

it("keeps a siege and its battery frozen overnight and resumes once with leftover time", async () => {
  await setup();
  await prisma.planetBuilding.create({data:{planetId:"world",type:"PLANETARY_DEFENSE",level:1}});
  vi.setSystemTime(new Date("2027-01-02T21:58:00Z"));
  const f = await send("a","home","CONQUER",100);
  const check = async (stamp:string) => {
    vi.setSystemTime(new Date(stamp));
    await jobService.processConquestTicks();
    return prisma.fleetShip.findFirstOrThrow({where:{fleetMovementId:f.id,type:"FIGHTER"}});
  };
  expect((await check("2027-01-03T03:00:00Z")).count).toBe(100);
  expect((await check("2027-01-03T08:02:59Z")).count).toBe(100);
  expect((await check("2027-01-03T08:03:00Z")).count).toBe(98);
  expect((await check("2027-01-03T08:03:01Z")).count).toBe(98);
});

it("rejects a stale daylight estimate without committing ships", async () => {
  await setup();
  vi.setSystemTime(new Date("2027-01-02T22:00:00Z"));
  await expect(fleetService.dispatchFleet("a", "home", "world", "ATTACK", { FIGHTER: 25 },
    undefined, null, undefined, undefined, undefined, undefined, undefined, undefined, false,
  )).rejects.toThrow("Night defense changed");
  expect(await prisma.fleetMovement.count()).toBe(0);
  expect(await prisma.planetShip.findFirst({where:{planetId:"home",type:"FIGHTER"}}))
    .toMatchObject({count:200});
});
