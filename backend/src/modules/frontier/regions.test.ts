import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { current, mines } from "../../config/balance";
import { regionalScores, stageOf } from "./regions";
import { sampleRegions } from "./development";
import { followUp, growth, rollOutpost, surveyFind } from "./encounters";
import { outpost } from "./pirates";
import { maintainSites, resolveSite, siteDetails } from "./sites";
import { deposit, minute, total } from "../mining/rules";
import { maintainFields } from "../mining/spawn";
import { regionReport } from "../balance/regionReport";
import { simulate } from "../balance/simulate";
import { fleetService } from "../fleet/fleet.service";
import { galaxyAtlas } from "../map/map.service";
async function colony(
  id: string,
  ownerId: string,
  x: number,
  ships: Record<string, number> = {},
  buildings: Record<string, number> = {},
) {
  await prisma.user.create({
    data: { id: ownerId, isSetupComplete: true, playerClass: "Harvester" },
  });
  await prisma.spaceObject.create({
    data: {
      id,
      x,
      y: 10,
      type: "PLANET",
      name: id,
      planet: {
        create: {
          ownerId,
          ships: { create: Object.entries(ships).map(([type, count]) => ({ type, count })) },
          buildings: {
            create: Object.entries(buildings).map(([type, level]) => ({ type, level })),
          },
        },
      },
    },
  });
}

it("smooths the surrounding economy across cell boundaries and decays when settlements disappear", () => {
  const stars = [0, 25, 75, 101].map((x, i) => ({
    x: x - 1,
    y: -1,
    id: "" + i,
    development: 0,
    sampledAt: new Date(0),
  }));
  const colonies = [{ systemId: "0", mines: 40 }];
  const sample = (hours: number) => regionalScores(stars, colonies, new Date(hours * 3600000));
  expect(sample(0)[0].score).toBe(0);
  const a = sample(1);
  expect(a[0].score).toBeGreaterThan(a[1].score);
  expect(a[1].score).toBeGreaterThan(a[2].score);
  expect(a[3].score).toBe(0);
  expect(sample(100)).toEqual(a);
  for (let i = 1; i <= 48; i++) {
    const rows = sample(i);
    stars.forEach((s, j) => {
      s.development = rows[j].score;
      s.sampledAt = new Date(i * 3600000);
    });
  }
  expect(stageOf(stars[0].development)).toBe(4);
  expect(stageOf(stars[1].development)).toBe(2);
  expect(regionalScores(stars, [], new Date(49 * 3600000))[0].score).toBeGreaterThan(30);
  expect([0, 8, 15, 22, 30].map(stageOf)).toEqual([0, 1, 2, 3, 4]);
});
it("keeps the original opening rolls and a starter slot even at Core", () => {
  const roll = () => 0.5;
  expect(deposit(roll, false, undefined, 0)).toEqual(deposit(roll));
  expect(deposit(roll, false, undefined, 4).initial).toBe(deposit(roll).initial * 15);
  expect(deposit(roll, true, undefined, 3).initial).toBe(deposit(roll, true).initial * 7);
  expect(deposit(() => 0.01, false, undefined, 4)).toEqual(deposit(() => 0.01));
  expect(rollOutpost(4, "starter", 0.96)).toBe("camp");
  expect(growth("Pirate camp", 4, true)).toBeUndefined();
  expect(rollOutpost(4, "regional", 0.96)).toBe("citadel");
  expect(followUp(4, 0.98)).toEqual({ kind: "raid", tier: "citadel" });
  const find = surveyFind(4, () => 0.9);
  expect(find.kind === "VEIN" && total(find.stock)).toBe(75000);
  const rolls = [0.1, 0.99];
  expect(surveyFind(4, () => rolls.shift()!)).toEqual({ kind: "flux", flux: 8 });
});
it("samples at most once per quarter hour and scales new fields without rescaling live sites", async () => {
  await colony("home", "Aster", 10, {}, Object.fromEntries(mines.map((m) => [m, 40])));
  const now = new Date();
  await prisma.spaceObject.create({
    data: {
      id: "sun",
      type: "STAR",
      name: "Sol",
      x: 4,
      y: 10,
      primaryOf: {
        create: {
          stellarClass: "YELLOW_DWARF",
          development: 32,
          sampledAt: new Date(+now - 3600000),
        },
      },
    },
  });
  await prisma.spaceObject.update({ where: { id: "home" }, data: { systemId: "sun" } });
  await Promise.all([sampleRegions(now), sampleRegions(now)]);
  expect(await prisma.regionSample.count()).toBe(1);
  const star = await prisma.solarSystem.findUniqueOrThrow({ where: { id: "sun" } });
  expect(star.development).toBeGreaterThan(32);
  expect(await galaxyAtlas("Aster")).toMatchObject([
    { star: { region: { name: "Core", ore: 15 } } },
  ]);
  await maintainFields(now);
  await maintainSites(now);
  const local = await prisma.spaceObject.findUniqueOrThrow({ where: { siteSlot: "sun/LOCAL/0" } });
  expect(local.regionStage).toBe(4);
  expect(siteDetails(local)?.suggestion).toBeLessThanOrEqual(4);
  expect(
    await prisma.spaceObject.count({ where: { type: "ASTEROID", regionStage: 4 } }),
  ).toBeGreaterThan(0);
  await prisma.solarSystem.update({ where: { id: "sun" }, data: { development: 0 } });
  await maintainSites(now);
  expect(
    (await prisma.spaceObject.findUniqueOrThrow({ where: { id: local.id } })).regionStage,
  ).toBe(4);
  const report = await regionReport(new Date(+now + minute));
  expect(report.stages[0].example).toMatchObject({ name: "Sol", score: 0 });
  expect(report.stages[4].pirates).toBe(2);
  expect(report.passive).toBeGreaterThan(0);
});
for (const early of [true, false])
  it(
    "resolves " + (early ? "before" : "after") + " reinforcements using the flight timestamp",
    async () => {
      await colony("home", "Aster", 10, { FIGHTER: 50 });
      const now = Date.now();
      await prisma.spaceObject.create({
        data: {
          id: "camp",
          x: 21,
          y: 10,
          type: "SITE",
          ...outpost("camp"),
          siteEnds: new Date(now + 60 * minute),
          reinforceAt: new Date(now + minute),
        },
      });
      await expect(
        fleetService.dispatchFleet(
          "Aster",
          "home",
          "camp",
          "ATTACK",
          { FIGHTER: 7 },
          "STANDARD",
          undefined,
          undefined,
          "Pirate camp",
        ),
      ).rejects.toThrow(/reinforcements/);
      const order = await fleetService.dispatchFleet("Aster", "home", "camp", "ATTACK", {
        FIGHTER: 7,
      });
      const f = await prisma.fleetMovement.update({
        where: { id: order.id },
        data: { arrivalTime: new Date(now + (early ? 30 : 90) * 1000) },
        include: { ships: true },
      });
      await maintainSites(new Date(now + 2 * minute));
      await prisma.$transaction((tx) => resolveSite(tx, f, () => 0.99));
      await prisma.fleetMovement.update({
        where: { id: f.id },
        data: { status: "COMPLETED", returnArrivalTime: new Date(now + 5 * minute) },
      });
      const body = JSON.parse((await prisma.message.findFirstOrThrow()).body);
      expect(total(body.loot)).toBe(early ? 500 : 1000);
      await prisma.regionSample.create({ data: { at: new Date(now - 1), production: 0 } });
      const report = await regionReport(new Date(now + 6 * minute));
      expect(report.traffic[0]).toMatchObject({
        attempts: 1,
        wins: 1,
        kind: "PIRATE",
        cargo: early ? 688 : 1050,
      });
    },
  );
it("replays expeditions, rival races and shared fields from one seed", () => {
  const run = {
    activity: "Optimizer",
    strategy: "Raider",
    stage: 2,
    rivals: 2,
    playerClass: "Harvester",
    preset: current,
  } as const;
  const a = simulate(run, 72, 42);
  expect(a.encounters).toEqual(simulate(run, 72, 42).encounters);
  for (const key of ["wins", "decoded", "contested", "misses", "leads"] as const)
    expect(a.encounters[key]).toBeGreaterThan(0);
  expect(total(a.raided)).toBeGreaterThan(0);
  expect(simulate({ ...run, rivals: 0 }, 72, 42).encounters.misses).toBe(0);
});
