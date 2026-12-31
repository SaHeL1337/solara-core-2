import { expect, it } from "vitest";
import { mines } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import { repairColonies } from "../../scripts/repair-colonies";
import { neutralWorld, populationFor } from "./population";

const minesOnly = mines.map((type) => ({ type, level: 1 }));
it("charges all completed levels, incomplete hulls and future buildings exactly once", () => {
  expect(neutralWorld(minesOnly)).toMatchObject({ population: 482, populationCapacity: 500 });
  expect(
    populationFor({
      buildings: [
        { type: "TITANIUM_MINE", level: 2 },
        { type: "HOUSING_BLOCK", level: 1 },
      ],
      queue: [
        { buildingType: "TITANIUM_MINE", targetLevel: 3 },
        { buildingType: "HOUSING_BLOCK", targetLevel: 2 },
      ],
      ships: [{ type: "MINER", count: 2 }],
      shipQueue: [{ shipType: "MINER", quantity: 5, completedCount: 2 }],
    }),
  ).toEqual({ population: 800 - 6 - 7 - 8 - 25, populationCapacity: 800 });
});
it("fits a generated garrison into real housing without reducing its defenses", () => {
  const rich = neutralWorld(
    [...minesOnly, { type: "HOUSING_BLOCK", level: 1 }],
    [{ type: "COLONY_SHIP", count: 16 }],
  );
  expect(rich.buildings.filter((b) => b.type === "HOUSING_BLOCK")).toEqual([
    { type: "HOUSING_BLOCK", level: 2 },
  ]);
  expect(rich).toMatchObject({ population: 282, populationCapacity: 1100 });
  expect(minesOnly).toHaveLength(3);
});
it("previews, applies and replays repairs with home, away and returning crews", async () => {
  await prisma.user.createMany({ data: [{ id: "SYSTEM" }, { id: "pilot", isNpc: true }] });
  await prisma.botPilot.create({ data: { id: "pilot", routine: "Regular", style: "Builder" } });
  for (const id of ["pilot", "SYSTEM"]) {
    await prisma.spaceObject.create({
      data: {
        id,
        name: id,
        x: id === "pilot" ? 10 : 21,
        y: 0,
        type: "PLANET",
        planet: {
          create: {
            ownerId: id,
            population: 500,
            populationCapacity: 1000,
            buildings: { create: minesOnly },
            ships: {
              create:
                id === "pilot" ? { type: "FIGHTER", count: 8 } : { type: "COLONY_SHIP", count: 12 },
            },
          },
        },
      },
    });
  }
  for (const status of ["EN_ROUTE", "RETURNING", "COMPLETED"] as const) {
    await prisma.fleetMovement.create({
      data: {
        originId: "pilot",
        userId: "pilot",
        targetId: "SYSTEM",
        missionType: "ATTACK",
        arrivalTime: new Date(),
        status,
        ships: { create: { type: "FIGHTER", count: 5 } },
      },
    });
  }
  const expected = { planets: 2, owned: 1, neutral: 1, housing: 1, styles: 1 };
  expect(await repairColonies()).toEqual(expected);
  expect(await prisma.planet.count({ where: { population: 500 } })).toBe(2);
  expect(await repairColonies(true)).toEqual(expected);
  expect(await prisma.planet.findUnique({ where: { id: "pilot" } })).toMatchObject({
    population: 464,
    populationCapacity: 500,
  });
  expect(await prisma.planet.findUnique({ where: { id: "SYSTEM" } })).toMatchObject({
    population: 182,
    populationCapacity: 800,
  });
  expect(await repairColonies(true)).toEqual({
    planets: 2,
    owned: 0,
    neutral: 0,
    housing: 0,
    styles: 0,
  });
});
