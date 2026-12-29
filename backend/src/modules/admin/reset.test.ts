import { expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../app";
import game from "../../config/game.json";
import { gameConfig, rules } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import * as sector from "../map/sector.service";
import { asteroidSlots } from "../map/map.generator";
import { completePlayerSetup, createUser, playerState } from "../users/users.service";
import { resetPlayer } from "./reset";
import { deleteUser } from "./admin.service";

const userId = "test-user-buildings";
const url = "/api/admin/users";
const homeOf = (ownerId: string) =>
  prisma.planet.findFirstOrThrow({
    where: { ownerId },
    include: { spaceObject: true, ships: true, buildings: true },
  });
const stamp = async (id = userId) =>
  (await prisma.user.findUniqueOrThrow({ where: { id } })).riftJoinedAt.toISOString();
const post = (id: string, startedAt?: string) =>
  request(app)
    .post(url + "/" + id + "/reset")
    .send({ startedAt });

it("gates resets, preserves the login and returns a progressed admin to the actual signup state", async () => {
  await createUser(userId);
  const old = await homeOf(userId);
  const count = await prisma.solarSystem.count();
  await completePlayerSetup(userId, "Tester", "Harvester");
  await prisma.user.update({
    where: { id: userId },
    data: {
      flux: 9000,
      colonyLicenses: 10,
      discoveryProgress: 300,
      freightPaused: true,
      freightCheck: new Date(),
      riftJoinedAt: new Date(0),
      researchGoalId: "DEEP_MINING",
      researchedNodes: { create: { nodeId: "PRODUCTION_1" } },
      researchQueue: {
        create: { nodeId: "PRODUCTION_2", costFlux: 5, durationSec: 600, finishedAt: new Date() },
      },
      tags: { create: { name: "Group", planets: { connect: { id: old.id } } } },
      templates: { create: { name: "Plan", buildings: [], ships: {} } },
      receivedMessages: { create: { senderId: "0", title: "Old", body: "Mail" } },
      riftContributions: { create: { wormholeId: "rift", reward: 1 } },
      scanReports: { create: { planetId: old.id, data: {} } },
      freight: {
        create: {
          originId: old.id,
          destinationId: "port",
          origin: "Here",
          destination: "There",
          requestId: "order",
          cargo: {},
          launchedAt: new Date(),
          arrivesAt: new Date(),
          returnsAt: new Date(),
        },
      },
      fleetMovements: {
        create: {
          missionType: "MINE",
          arrivalTime: new Date(),
          originId: old.id,
          ships: { create: { type: "MINER", count: 2 } },
          resources: { create: { type: "TITANIUM", amount: 123 } },
        },
      },
    },
  });
  await prisma.planet.update({
    where: { id: old.id },
    data: {
      autoBuild: true,
      population: 1,
      ships: { create: { type: "FIGHTER", count: 7 } },
      queue: {
        create: {
          buildingType: "STORAGE",
          targetLevel: 1,
          costFlux: 0,
          costTitanium: 1,
          costSilicate: 1,
          costIsotope: 1,
          durationSec: 10,
          position: 1,
          finishedAt: new Date(),
        },
      },
      shipQueue: {
        create: {
          shipType: "MINER",
          quantity: 20,
          costTitanium: 1,
          costSilicate: 1,
          costIsotope: 1,
          durationSec: 5,
          position: 1,
        },
      },
    },
  });
  await prisma.riftRaid.create({
    data: {
      ownerId: userId,
      targetId: old.id,
      wormholeId: "rift",
      launchedAt: new Date(),
      arrivesAt: new Date(),
      strength: 100,
    },
  });
  await prisma.fluxTrade.create({
    data: {
      userId,
      planetId: old.id,
      titaniumSpent: 1,
      silicateSpent: 1,
      isotopeSpent: 1,
      fluxGained: 1,
      multiplier: 1,
      capacityUsed: 1,
      tradeDurationSec: 10,
      completesAt: new Date(),
    },
  });
  await prisma.highscore.create({
    data: {
      userId,
      day: new Date(),
      updatedAt: new Date(),
      buildings: 1,
      units: 1,
      research: 1,
      planets: 1,
      mining: 1,
      raids: 1,
      launches: 1,
      flux: 1,
    },
  });
  const before = await playerState(userId, old.id, "");
  await post(userId, await stamp()).expect(403);
  game.gameAdmins.push(userId);
  try {
    await prisma.user.create({ data: { id: "npc", isNpc: true } });
    await post("SYSTEM", await stamp("SYSTEM")).expect(400);
    await post("npc", await stamp("npc")).expect(400);
    await post("missing", await stamp()).expect(404);
    await post(userId).expect(400);
    const list = (await request(app).get(url).expect(200)).body;
    const player = list.find((u: any) => u.id === userId);
    expect(player.displayName).toBe("Tester");
    await post(userId, player.startedAt).expect(200);
    await post(userId, player.startedAt).expect(409);
    await request(app).get(url).expect(200);
  } finally {
    game.gameAdmins.pop();
  }
  const state = await playerState(userId, old.id, before!.version);
  expect(state).toMatchObject({
    id: userId,
    displayName: null,
    playerClass: null,
    isSetupComplete: false,
    isDefeated: false,
    flux: gameConfig.newPlayerSetup.flux,
    licenses: { owned: 1, total: 1, reserved: 0 },
    discoveryProgress: 0,
    freightPaused: false,
    freightCheck: null,
    researchGoalId: null,
    tags: [],
    researchedNodes: [],
  });
  const fresh = await homeOf(userId);
  expect(state!.active!.id).toBe(fresh.id);
  expect(fresh.id).not.toBe(old.id);
  expect(fresh).toMatchObject({
    population: rules.startingCrew,
    populationCapacity: rules.startingCapacity,
    storageCapacity: rules.baseStorage,
    autoBuild: false,
    ships: old.ships,
  });
  expect(fresh.spaceObject).toMatchObject({
    name: "Home Planet",
    titanium: old.spaceObject.titanium,
    silicate: old.spaceObject.silicate,
    isotope: old.spaceObject.isotope,
  });
  expect(Object.fromEntries(fresh.buildings.map((b) => [b.type, b.level]))).toEqual(
    gameConfig.newPlayerSetup.buildings,
  );
  expect(await prisma.solarSystem.count()).toBe(count);
  expect(
    await prisma.asteroid.count({
      where: { object: { systemId: fresh.spaceObject.systemId }, depletedAt: null },
    }),
  ).toBe(asteroidSlots({ x: fresh.spaceObject.x - 6, y: fresh.spaceObject.y }, 1));
  expect(
    await Promise.all([
      prisma.fleetMovement.count(),
      prisma.fleetShip.count(),
      prisma.fleetResource.count(),
      prisma.shipQueue.count(),
      prisma.buildingQueue.count(),
      prisma.researchQueue.count(),
      prisma.tag.count(),
      prisma.planetTemplate.count(),
      prisma.riftContribution.count(),
      prisma.riftRaid.count(),
      prisma.fluxTrade.count(),
      prisma.highscore.count({ where: { userId } }),
      prisma.scanReport.count(),
      prisma.message.count(),
      prisma.freight.count(),
    ]),
  ).toEqual(Array(15).fill(0));
  const setup = Date.now();
  await completePlayerSetup(userId, "SecondRun", "Commander");
  expect(Date.parse(await stamp())).toBeGreaterThanOrEqual(setup);
  const started = await stamp();
  const results = await Promise.allSettled([
    resetPlayer(userId, started),
    resetPlayer(userId, started),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await prisma.planet.count({ where: { ownerId: userId } })).toBe(1);
  expect(await prisma.solarSystem.count()).toBe(count);
});

it("releases colonies, returns visitors and resumes a rival's shipyard without wiping their progress", async () => {
  await createUser(userId);
  await createUser("rival");
  const home = await homeOf(userId),
    rival = await homeOf("rival");
  const colony = await homeOf("SYSTEM");
  await prisma.planet.update({
    where: { id: colony.id },
    data: { ownerId: userId, autoShips: true },
  });
  await prisma.conquest.createMany({
    data: [
      { initiatorId: userId, spaceObjectId: rival.id, conquestPointsRequired: 100 },
      { initiatorId: "rival", spaceObjectId: colony.id, conquestPointsRequired: 100 },
    ],
  });
  const order = await prisma.shipQueue.create({
    data: {
      planetId: rival.id,
      shipType: "FIGHTER",
      quantity: 5,
      position: 1,
      costTitanium: 1,
      costSilicate: 1,
      costIsotope: 1,
      durationSec: 5,
      pausedAt: new Date(),
      startedAt: new Date(),
    },
  });
  for (const [status, targetId] of [
    ["HOLDING", colony.id],
    ["EN_ROUTE", home.id],
  ] as const)
    await prisma.fleetMovement.create({
      data: {
        userId: "rival",
        originId: rival.id,
        targetId,
        targetOwner: userId,
        startTime: new Date(Date.now() - 10000),
        arrivalTime: new Date(Date.now() + 30000),
        missionType: "CONQUER",
        status,
        ships: { create: { type: "FIGHTER", count: 5 } },
      },
    });
  await resetPlayer(userId, await stamp());
  expect(await prisma.conquest.count({ where: { isActive: true } })).toBe(0);
  expect(
    await prisma.fleetMovement.count({
      where: { userId: "rival", status: "RETURNING", returnArrivalTime: { not: null } },
    }),
  ).toBe(2);
  expect(await prisma.fleetShip.count()).toBe(2);
  const recall = await prisma.message.findFirstOrThrow({
    where: { recipientId: "rival", title: { contains: "Orders cancelled" } },
  });
  expect(JSON.parse(recall.body)).toMatchObject({
    missionType: "CONQUER", target: { id: home.id, x: home.spaceObject.x, y: home.spaceObject.y },
  });
  expect(
    (await prisma.shipQueue.findUniqueOrThrow({ where: { id: order.id } })).pausedAt,
  ).toBeNull();
  expect(await prisma.planet.findUnique({ where: { id: colony.id } })).toMatchObject({
    ownerId: "SYSTEM",
    autoShips: false,
    planetType: colony.planetType,
  });
  expect(await homeOf("rival")).toEqual(rival);
  expect(await prisma.message.count({ where: { recipientId: userId } })).toBe(0);
  expect(await prisma.planet.count({ where: { ownerId: userId } })).toBe(1);
});

it("returns a besieger and reports the outcome if the defender is deleted", async () => {
  await createUser(userId);
  await createUser("rival");
  const home = await homeOf(userId), rival = await homeOf("rival");
  const siege = await prisma.conquest.create({
    data: { initiatorId: "rival", spaceObjectId: home.id, conquestPointsRequired: 100 },
  });
  const fleet = await prisma.fleetMovement.create({
    data: {
      userId: "rival", originId: rival.id, targetId: home.id, targetOwner: userId,
      siegeId: siege.id, missionType: "CONQUER", status: "HOLDING",
      startTime: new Date(Date.now() - 60000), arrivalTime: new Date(),
      ships: { create: { type: "FIGHTER", count: 10 } },
    },
  });
  await deleteUser(userId);
  expect(await prisma.conquest.count()).toBe(0);
  expect(await prisma.fleetMovement.findUniqueOrThrow({ where: { id: fleet.id } })).toMatchObject({
    status: "RETURNING", targetId: null, returnArrivalTime: expect.any(Date),
  });
  const reports = await prisma.message.findMany({ where: { recipientId: "rival" } });
  expect(reports).toHaveLength(1);
  expect(JSON.parse(reports[0].body)).toMatchObject({
    type: "SIEGE_REPORT", ended: true, target: { x: home.spaceObject.x, y: home.spaceObject.y },
    message: expect.stringContaining("left the galaxy"),
  });
});

it("rolls back all cleanup if spawning fails, and can restart a defeated player", async () => {
  await prisma.user.create({
    data: {
      id: userId,
      isDefeated: true,
      flux: 80,
      receivedMessages: { create: { senderId: "0", title: "Old", body: "Mail" } },
    },
  });
  const started = await stamp();
  const spawn = vi.spyOn(sector, "createSector").mockRejectedValueOnce(new Error("spawn failed"));
  try {
    await expect(resetPlayer(userId, started)).rejects.toThrow("spawn failed");
  } finally {
    spawn.mockRestore();
  }
  expect(await prisma.user.findUnique({ where: { id: userId } })).toMatchObject({
    isDefeated: true,
    flux: 80,
  });
  expect(await prisma.message.count()).toBe(1);
  await resetPlayer(userId, started);
  expect(await prisma.user.findUnique({ where: { id: userId } })).toMatchObject({
    isDefeated: false,
    isSetupComplete: false,
  });
  expect(await prisma.planet.count({ where: { ownerId: userId } })).toBe(1);
});

it("leaves a shared asteroid and an incoming rival miner in place", async () => {
  await createUser(userId);
  await createUser("rival");
  const home = await homeOf(userId);
  const rival = await homeOf("rival");
  const field = await prisma.asteroid.findFirstOrThrow({
    where: { object: { systemId: home.spaceObject.systemId } },
  });
  const mining = await prisma.fleetMovement.create({
    data: {
      userId: "rival",
      originId: rival.id,
      targetId: field.id,
      missionType: "MINE",
      arrivalTime: new Date(Date.now() + 30000),
      ships: { create: { type: "MINER", count: 2 } },
    },
  });
  await resetPlayer(userId, await stamp());
  expect((await homeOf(userId)).spaceObject.systemId).not.toBe(home.spaceObject.systemId);
  expect(await prisma.asteroid.findUnique({ where: { id: field.id } })).toEqual(field);
  expect(await prisma.fleetMovement.findUnique({ where: { id: mining.id } })).toEqual(mining);
});
