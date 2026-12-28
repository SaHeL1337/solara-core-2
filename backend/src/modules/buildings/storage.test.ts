import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { upgradeStorage } from "../../scripts/upgrade-storage";
import { simulateTemplate } from "../templates/templates.service";
import { getBuildingConfig, storageCapacity } from "./buildings.config.service";

it("increases the gain every level and matches the template preview", () => {
  const { maxLevel } = getBuildingConfig("STORAGE", 0, 1);
  const preview = simulateTemplate(Array(maxLevel).fill("STORAGE"), {});
  expect(preview.errors).toEqual([]);
  expect(storageCapacity(0)).toBe(10000);
  let gain = 0;
  for (let level = 1; level <= maxLevel; level++) {
    const config = getBuildingConfig("STORAGE", level - 1, level);
    expect(config.productionIncrease).toBeGreaterThan(gain);
    gain = config.productionIncrease;
    expect(storageCapacity(level - 1) + gain).toBe(storageCapacity(level));
    expect(preview.trace[level - 1].storage).toBe(storageCapacity(level));
  }
  expect(storageCapacity(20)).toBe(6011000);
  expect(storageCapacity(40)).toBe(221126000);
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
          buildings: { create: [{ type: "STORAGE", level: 5 }, { type: "TITANIUM_MINE", level: 20 }] },
        },
      },
    },
  });
  expect(await upgradeStorage()).toBe(1);
  expect(await upgradeStorage()).toBe(0);
  expect(await prisma.planet.findUniqueOrThrow({
    where: { id: "warehouse" }, include: { spaceObject: true },
  })).toMatchObject({
    storageCapacity: 333000,
    spaceObject: { titanium: 10000, silicate: 350000, isotope: 42 },
  });
});
