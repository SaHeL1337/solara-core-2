import { expect, it, vi } from "vitest";
import buildings from "../../config/buildings.json";
import { prisma } from "../../lib/prisma";
import { getBuildingConfig } from "../buildings/buildings.config.service";
import { order } from "../empire/orders";
import { finishBuildings } from "../jobs/production";
import { basicOutpostSteps } from "./basicOutpost";
import { PREDEFINED_TEMPLATES, simulateTemplate } from "./templates.service";

const caps = Object.fromEntries(Object.entries(buildings).map(([type, b]) => [type, b.maxLevel]));
const preset = PREDEFINED_TEMPLATES.find((t) => t.id === "predefined-basic-outpost")!;

it("prioritizes all three producers, then reaches every configured maximum", () => {
  expect(preset.buildings.slice(0, 4)).toEqual([
    "HOUSING_BLOCK",
    "TITANIUM_MINE",
    "SILICATE_MINE",
    "ISOTOPE_COLLECTOR",
  ]);
  expect(simulateTemplate(preset.buildings, preset.ships).errors).toEqual([]);
  const levels: Record<string, number> = {};
  for (const type of preset.buildings) levels[type] = (levels[type] ?? 0) + 1;
  expect(levels).toEqual(caps);
  const mineEnd = Math.max(
    ...["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"].map((t) =>
      preset.buildings.lastIndexOf(t),
    ),
  );
  expect(preset.buildings.indexOf("TRADING_HUB")).toBeGreaterThan(mineEnd);
  expect(preset.buildings.indexOf("PLANETARY_DEFENSE")).toBeGreaterThan(mineEnd);
  expect(preset.buildings.slice(0, mineEnd).filter((k) => k === "SHIPYARD")).toHaveLength(1);
});

it("keeps all reachable prices and makes late levels fit their warehouses", () => {
  for (const type of ["STORAGE", "HOUSING_BLOCK", "SHIPYARD", "GOVERNMENT_BUILDING", "TRADING_HUB"]) {
    let last = 0;
    for (let i = 1; i <= caps[type]; i++) {
      const { cost } = getBuildingConfig(type, i - 1, i);
      const old = Math.floor(100 * 1.5 ** (i - 1));
      const capacity = 10000 + 50000 * (type === "STORAGE" ? i - 1 : caps.STORAGE);
      if (old <= capacity) expect(cost.titanium).toBe(old);
      expect(cost.titanium).toBeGreaterThan(last);
      expect(cost.titanium).toBeLessThanOrEqual(capacity);
      expect(cost.silicate).toBe(cost.titanium);
      last = cost.titanium;
    }
  }
});

it("finishes from a stranded outpost and a low-housing colony using only local production", async () => {
  const userId = "outpost-owner";
  await prisma.user.create({
    data: {
      id: userId,
      researchedNodes: {
        create: [{ nodeId: "PRODUCTION_1" }, { nodeId: "PLANNING" }, { nodeId: "AUTO_BUILD" }],
      },
    },
  });
  const copy = await prisma.planetTemplate.create({
    data: { userId, name: "My copy", buildings: basicOutpostSteps, ships: preset.ships },
  });
  const worlds = [
    {
      id: "stranded",
      planId: copy.id,
      stock: 200,
      free: 500,
      storage: 10000,
      levels: { HOUSING_BLOCK: 2, SHIPYARD: 2, STORAGE: 7, ISOTOPE_COLLECTOR: 4, TRADING_HUB: 2 },
    },
    {
      id: "crowded",
      planId: preset.id,
      stock: 10000,
      free: 157,
      storage: 160000,
      levels: {
        HOUSING_BLOCK: 8,
        SHIPYARD: 1,
        STORAGE: 8,
        TITANIUM_MINE: 2,
        SILICATE_MINE: 1,
        ISOTOPE_COLLECTOR: 9,
        TRADING_HUB: 3,
      },
    },
  ];
  for (const [x, w] of worlds.entries()) {
    await prisma.spaceObject.create({
      data: {
        id: w.id,
        name: w.id,
        x,
        y: 5,
        type: "PLANET",
        titanium: w.stock,
        silicate: w.stock,
        isotope: 10000,
        planet: {
          create: {
            ownerId: userId,
            population: w.free,
            populationCapacity: 1000,
            storageCapacity: w.storage,
            planId: w.planId,
            autoBuild: true,
            buildings: { create: Object.entries(w.levels).map(([type, level]) => ({ type, level })) },
          },
        },
      },
    });
  }
  const ids = worlds.map((w) => w.id);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    // Let each batch finish, then accrue two hours of production before the next check.
    for (let i = 0; i < basicOutpostSteps.length; i++) {
      const { result } = await order(userId, ids, { kind: "auto" });
      if (!i)
        expect(result.find((r) => r.id === "stranded")?.queued).toEqual([
          "Titanium Mine 1",
          "Silicate Mine 1",
        ]);
      if (result.every((r) => r.notes.includes("Construction complete"))) break;
      expect(
        result.some((r) => r.queued.length > 0),
        JSON.stringify(result),
      ).toBe(true);
      vi.setSystemTime(Date.now() + 7200000);
      await finishBuildings();
      vi.setSystemTime(Date.now() + 7200000);
    }
  } finally {
    vi.useRealTimers();
  }
  for (const id of ids) {
    const planet = await prisma.planet.findUniqueOrThrow({
      where: { id },
      include: { buildings: true },
    });
    expect(Object.fromEntries(planet.buildings.map((b) => [b.type, b.level]))).toEqual(caps);
    expect(planet.storageCapacity).toBe(221126000);
    expect(planet.population).toBeGreaterThan(0);
  }
}, 30000);
