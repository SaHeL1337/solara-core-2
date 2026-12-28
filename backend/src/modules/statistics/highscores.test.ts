import { beforeEach, expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { refreshHighscores, getHighscores } from "./highscores";
import { statisticsService } from "./statistics.service";

const pilot = "test-user-buildings";
const now = new Date("2026-01-01T22:00:00Z");
const next = new Date("2026-01-02T00:00:00Z");
beforeEach(async () => {
  await prisma.$executeRaw`DELETE FROM "Highscore"`;
});

async function player(id: string, count: number, npc = false) {
  await prisma.user.create({
    data: { id, displayName: id === pilot ? "Rhea" : id, isSetupComplete: true, isNpc: npc },
  });
  await prisma.spaceObject.create({
    data: {
      type: "PLANET",
      name: id,
      id,
      planet: {
        create: {
          ownerId: id,
          ships: { create: { type: "MINER", count } },
          buildings: { create: { type: "TITANIUM_MINE", level: 6 } },
        },
      },
    },
  });
}

it("values completed assets and research, counts deployed units once and mirrors the dashboard", async () => {
  await player(pilot, 6);
  await prisma.researchedNode.create({ data: { userId: pilot, nodeId: "PRODUCTION_1" } });
  for (const status of ["OPERATING", "EN_ROUTE", "HOLDING", "RETURNING", "COMPLETED"] as const) {
    await prisma.fleetMovement.create({
      data: {
        status,
        missionType: "MINE",
        userId: pilot,
        startTime: now,
        arrivalTime: now,
        returnArrivalTime: now,
        cargoLimit: 100,
        minedFlux: 3,
        resources: { create: { type: "TITANIUM", amount: 25 } },
        ships: { create: { type: "MINER", count: 1 } },
      },
    });
  }
  await refreshHighscores(now);
  const { me } = await getHighscores(pilot, "all", "", 1);
  expect(me).toMatchObject({
    name: "Rhea",
    rank: 1,
    previousRank: null,
    planets: 1,
    buildings: 1,
    units: 3,
    research: 1,
    all: 5,
    launches: 5,
    mining: 25,
    flux: 3,
  });
  const day = (await statisticsService.getDailyStatistics(pilot, now)).days[29];
  for (const k of ["launches", "mining", "raids", "flux"] as const) expect(me![k]).toBe(day[k].total);
  await prisma.planetShip.updateMany({ data: { count: 0 } });
  expect(await refreshHighscores(new Date(+now + 1000))).toBe(false);
  expect(await refreshHighscores(new Date(+now + 1000), { force: true })).toBe(true);
  await refreshHighscores(new Date(+now + 300000));
  expect((await getHighscores(pilot, "units", "", 1)).me?.units).toBe(1);
});

it("ranks NPCs equally, handles ties, movement and the UTC boundary, never leaks identifiers", async () => {
  await player(pilot, 50);
  await player("Ori", 30, true);
  await player("Tia", 30, true);
  await player("Uma", 10);
  await player("SYSTEM", 900);
  await player("Lost", 900);
  await prisma.user.update({ where: { id: "Lost" }, data: { isDefeated: true } });
  await refreshHighscores(now);
  const first = await getHighscores(pilot, "units", "", 1);
  expect(first.hasPrevious).toBe(false);
  expect(first.rows.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  expect(first.rows[1].gap).toBe(9);
  expect(first.rows[1]).not.toHaveProperty("isNpc");
  expect(JSON.stringify(first)).not.toContain(pilot);
  await prisma.planetShip.updateMany({ where: { planetId: "Ori" }, data: { count: 100 } });
  await refreshHighscores(next);
  const board = await getHighscores(pilot, "units", "oRi", 1);
  expect(board.hasPrevious).toBe(true);
  expect(board.rows).toHaveLength(1);
  expect(board.me).toMatchObject({ rank: 2, previousRank: 1 });
  expect(board.rows[0]).toMatchObject({ rank: 1, previousRank: 2 });
  const stable = await getHighscores(pilot, "buildings", "", 1);
  expect(stable.me).toMatchObject({ rank: 1, previousRank: 1 });
  await refreshHighscores(new Date(+next + 2 * 86400000));
  expect((await getHighscores(pilot, "units", "", 1)).me?.previousRank).toBeNull();
});

it("preserves global ranks through search, pagination and find-me; validates categories", async () => {
  for (let i = 1; i <= 26; i++) await player("Pilot " + i, i * 10, true);
  await player(pilot, 0);
  await refreshHighscores(now);
  const path = "/api/statistics/highscores";
  await request(app)
    .get(path + "?category=constructor")
    .expect(400);
  const {
    body: { data },
  } = await request(app)
    .get(path + "?page=me")
    .expect(200);
  expect(data).toMatchObject({ total: 27, page: 2, me: { rank: 27 } });
  expect(data.rows).toHaveLength(2);
  expect((await getHighscores(pilot, "all", "rhea", 1)).rows[0].rank).toBe(27);
  expect((await getHighscores(pilot, "mining", "", 1)).me?.rank).toBeNull();
});
