import { expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { statisticsService } from "./statistics.service";

it("returns a full empty calendar for a new commander", async () => {
  const { body } = await request(app).get("/api/statistics/daily").expect(200);
  expect(body.data.days).toHaveLength(30);
  expect(body.data.days[29]).toMatchObject({
    mining: { total: 0 },
    raids: { total: 0 },
    flux: { total: 0 },
    launches: { total: 0 },
  });
});

it("separates launch and return days, excludes lost and incoming cargo, and scopes stats to the player", async () => {
  const userId = "pilot",
    other = "neighbor";
  await prisma.user.createMany({ data: [{ id: userId }, { id: other }] });
  const now = new Date("2026-01-01T04:30:00Z");
  const yesterday = new Date("2025-12-31T23:59:00Z");
  const today = new Date("2026-01-01T00:00:00Z");
  async function fleet(
    type: "MINE" | "ATTACK",
    owner = userId,
    ships = 1,
    returning = false,
    at = today,
  ) {
    await prisma.fleetMovement.create({
      data: {
        userId: owner,
        missionType: type,
        status: returning ? "RETURNING" : "COMPLETED",
        startTime: yesterday,
        arrivalTime: yesterday,
        returnArrivalTime: at,
        resources: {
          create: [
            { type: "TITANIUM", amount: 40 },
            { type: "ISOTOPE", amount: 5 },
          ],
        },
        ships: ships ? { create: { type: "FIGHTER", count: ships } } : undefined,
      },
    });
  }
  await fleet("ATTACK");
  await fleet("MINE");
  await fleet("MINE");
  await fleet("ATTACK", other);
  await fleet("ATTACK", userId, 0);
  await fleet("MINE", userId, 1, true);
  await fleet("MINE", userId, 1, false, yesterday);
  for (const owner of [userId, userId, other])
    await prisma.fluxTrade.create({
      data: {
        userId: owner,
        planetId: "home",
        titaniumSpent: 3000,
        silicateSpent: 3000,
        isotopeSpent: 3000,
        fluxGained: 3,
        multiplier: 1,
        capacityUsed: 3,
        tradeDurationSec: 300,
        createdAt: today,
        completesAt: today,
      },
    });
  const { days, resetAt } = await statisticsService.getDailyStatistics(userId, now);
  expect(resetAt.toISOString()).toBe("2026-01-02T00:00:00.000Z");
  expect(days[28]).toMatchObject({
    date: "2025-12-31",
    launches: { total: 6, missions: { MINE: 4, ATTACK: 2 } },
    mining: { total: 45 },
  });
  expect(days[29]).toMatchObject({
    date: "2026-01-01",
    mining: { total: 90, trips: 2, largest: 45, titanium: 80, isotope: 10, silicate: 0 },
    raids: { total: 45, trips: 1 },
    launches: { total: 0 },
    flux: { total: 6, exchanges: 2, largest: 3 },
  });
});
