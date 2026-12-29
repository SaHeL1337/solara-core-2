import { expect, it } from "vitest";
import { current, live, materialize, validate } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import { curves } from "../balance/curves";
import { simulate } from "../balance/simulate";
import { order } from "../empire/orders";
import { finishBuildings } from "../jobs/production";
import { constructionSeconds, governmentDiscount } from "./buildings.config.service";
import { addToQueue, getBuildings } from "./buildings.service";
import { buildingReference } from "./reference";

it("v11 keeps levels 1–10 and all prices, output, research and ships unchanged", () => {
  const prior = validate(require("../../../balance/first-light-v10.json"));
  const v11 = validate(require("../../../balance/first-light-v11.json"));
  expect(v11.values).toEqual({ ...prior.values, finalBuildHours: 50, governmentPercent: 1.5 });
  const old = materialize(prior);
  const a = curves(old),
    b = curves(materialize(v11));
  expect(a.ships).toEqual(b.ships);
  expect(a.research).toEqual(b.research);
  expect(constructionSeconds(1000, 40, old)).toBe(1000);
  for (const [key, rows] of Object.entries(b.buildings)) {
    expect(rows.slice(0, 11)).toEqual(a.buildings[key].slice(0, 11));
    let last = 0;
    for (const row of rows.slice(1)) {
      const n = row.level;
      expect(row.cost).toEqual(a.buildings[key][n].cost);
      expect(row.output).toBe(a.buildings[key][n].output);
      expect(row.seconds).toBeGreaterThan(last);
      last = row.seconds;
    }
    expect(last).toBe(50 * 3600);
    expect(constructionSeconds(last, 40)).toBe(20 * 3600);
    expect(constructionSeconds(last, 20)).toBe(35 * 3600);
  }
  expect(b.buildings.TITANIUM_MINE[20].seconds).toBe(3070);
  expect(b.buildings.TITANIUM_MINE[39].seconds).toBeGreaterThan(47 * 3600);
  expect(b.buildings.HOUSING_BLOCK[59].seconds).toBeGreaterThan(48 * 3600);
  const ref = buildingReference("GOVERNMENT_BUILDING");
  expect(ref.metrics[0].values[40]).toBe(60);
  expect(ref.governmentDiscounts[39]).toBe(58.5);
  expect(governmentDiscount(41)).toBe(60);
});

it("quotes and schedules discounts in queue order, including automatic construction on a different planet", async () => {
  const userId = "planner";
  await prisma.user.create({
    data: {
      id: userId,
      researchedNodes: {
        create: [{ nodeId: "QUEUE_1" }, { nodeId: "QUEUE_2" }, { nodeId: "AUTO_BUILD" }],
      },
    },
  });
  await prisma.planetTemplate.create({
    data: {
      id: "gov",
      name: "Fast",
      userId,
      buildings: ["GOVERNMENT_BUILDING", "STORAGE"],
      ships: {},
    },
  });
  for (const [x, id] of ["home", "colony"].entries()) {
    await prisma.spaceObject.create({
      data: {
        id,
        name: id,
        type: "PLANET",
        x,
        y: 1,
        titanium: 60000000,
        silicate: 60000000,
        isotope: 60000000,
        planet: {
          create: {
            ownerId: userId,
            population: 500,
            storageCapacity: 60000000,
            planId: "gov",
            autoBuild: true,
            buildings:
              id === "home"
                ? {
                    create: [
                      { type: "GOVERNMENT_BUILDING", level: 39 },
                      { type: "TITANIUM_MINE", level: 38 },
                    ],
                  }
                : undefined,
          },
        },
      },
    });
  }
  const read = () => getBuildings(userId, "home");
  const firstQuote = (await read()).available.TITANIUM_MINE;
  expect(firstQuote.buildTimeInSeconds).toBe(constructionSeconds(firstQuote.baseSeconds!, 39));
  await addToQueue(userId, "home", "TITANIUM_MINE");
  await addToQueue(userId, "home", "GOVERNMENT_BUILDING");
  const preview = await read();
  expect(preview.government).toMatchObject({ level: 40, reduction: 60 });
  expect(preview.available.TITANIUM_MINE).toMatchObject({
    baseSeconds: 180000,
    buildTimeInSeconds: 72000,
  });
  await addToQueue(userId, "home", "TITANIUM_MINE");
  const { queue } = await read();
  expect(queue.map((q) => q.durationSec)).toEqual([firstQuote.buildTimeInSeconds, 74700, 72000]);
  expect(+queue[2].finishedAt - +queue[0].finishedAt).toBe((74700 + 72000) * 1000);
  await finishBuildings(queue[1].finishedAt);
  expect((await read()).queue[0]).toMatchObject({
    status: "BUILDING",
    durationSec: 72000,
    finishedAt: queue[2].finishedAt,
  });
  expect((await getBuildings(userId, "colony")).government.reduction).toBe(0);
  await order(userId, ["colony"], { kind: "auto" });
  expect((await getBuildings(userId, "colony")).queue.map((q) => q.buildingType)).toEqual([
    "GOVERNMENT_BUILDING",
    "STORAGE",
  ]);
});

it("applies the local speed bonus when running a Balance Lab scenario", () => {
  const run = (governmentPercent: number) =>
    simulate(
      {
        preset: {
          ...current,
          values: { ...current.values, governmentPercent, "start.GOVERNMENT_BUILDING": 40 },
        },
        activity: "Optimizer",
        strategy: "Balanced",
        playerClass: "Harvester",
      },
      1,
      42,
    );
  expect(run(0).milestones["First upgrade"]).toBe(10);
  expect(run(1.5).milestones["First upgrade"]).toBe(4);
});
