import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { upgradeStorage } from "../../scripts/upgrade-storage";
import { finishBuildings } from "../jobs/production";
import { addToQueue } from "./buildings.service";
import { getConfig, simulateTemplate } from "../templates/templates.service";
import { getBuildingConfig, storageCapacity } from "./buildings.config.service";

it("increases the gain every level and matches the template preview", () => {
  const { maxLevel } = getBuildingConfig("STORAGE", 0, 1);
  const preview = simulateTemplate(Array(maxLevel).fill("STORAGE"), {});
  expect(preview.errors).toEqual([]);
  expect(storageCapacity(0)).toBe(4500);
  expect(getConfig().baseStorage).toBe(storageCapacity(0));
  let gain = 0;
  for (let level = 1; level <= maxLevel; level++) {
    const config = getBuildingConfig("STORAGE", level - 1, level);
    expect(config.productionIncrease).toBeGreaterThan(gain);
    gain = config.productionIncrease;
    expect(storageCapacity(level - 1) + gain).toBe(storageCapacity(level));
    expect(preview.trace[level - 1].storage).toBe(storageCapacity(level));
  }
  expect(storageCapacity(1)).toBe(6700);
  expect(storageCapacity(2)).toBe(9400);
  expect(storageCapacity(3)).toBe(12700);
  expect(storageCapacity(4)).toBe(16700);
  expect(storageCapacity(10)).toBe(67500);
  expect(storageCapacity(20)).toBe(528100);
  expect(storageCapacity(40)).toBe(28464900);
});

it("settles production at the old limit once and preserves excess stock", async () => {
  await prisma.user.create({ data: { id: "storage-owner" } });
  await prisma.spaceObject.create({
    data: {
      id: "warehouse", name: "Warehouse", x: 5, y: 7, type: "PLANET",
      titanium: 0, silicate: 350000, isotope: 42, updatedAt: new Date(Date.now() - 3600000),
      planet: {
        create: {
          ownerId: "storage-owner", storageCapacity: 10000,
          buildings: { create: [{ type: "STORAGE", level: 5 }, { type: "TITANIUM_MINE", level: 35 }] },
        },
      },
    },
  });
  expect(await upgradeStorage()).toBe(1);
  expect(await upgradeStorage()).toBe(0);
  expect(await prisma.planet.findUniqueOrThrow({
    where: { id: "warehouse" }, include: { spaceObject: true },
  })).toMatchObject({
    storageCapacity: 21500,
    spaceObject: { titanium: 10000, silicate: 350000, isotope: 42 },
  });
});

it("adds the same first upgrade to a new home and an existing larger depot", async () => {
  await prisma.user.create({ data: { id: "owner" } });
  for (const [x, capacity] of [4500, 10000].entries()) {
    const id = "planet-" + x;
    await prisma.spaceObject.create({
      data: {
        id, x, y: 1, name: id, type: "PLANET", titanium: 3920, silicate: 2800, isotope: 1680,
        planet: { create: { ownerId: "owner", storageCapacity: capacity } },
      },
    });
    await addToQueue("owner", id, "STORAGE");
  }
  await finishBuildings(new Date(Date.now() + 60000));
  const worlds = await prisma.planet.findMany({ where: { ownerId: "owner" }, orderBy: { id: "asc" } });
  expect(worlds.map(p => p.storageCapacity)).toEqual([6700, 12200]);
});
