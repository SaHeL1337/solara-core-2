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

it("shows the defender a reversal after their shot drops the fleet below minimum", async () => {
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
    { nextChange: 7, initiatorName: "Nova" },
  ]);
  expect((await conquestService.getConquestStatus("world", "leader"))?.defense).toBeUndefined();
  const shot = await request(app).post("/api/conquest/defend/world").expect(200);
  expect(shot.body.data.shipsDestroyed).toEqual([{ type: "FIGHTER", count: 10 }]);
  await request(app).post("/api/conquest/defend/world").expect(400);
  const status = (await request(app).get("/api/conquest/status/world").expect(200)).body.data;
  expect(status).toMatchObject({ totalHoldingPopulation: 4, nextChange: -5, ownerName: "Orion" });
  expect(status?.defense?.cooldownRemainingSeconds).toBeGreaterThan(0);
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
