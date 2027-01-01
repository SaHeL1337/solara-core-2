import { expect, it, vi } from "vitest";
import buildings from "../../config/buildings.json";
import { prisma } from "../../lib/prisma";
import { storageCapacity, getBuildingConfig } from "../buildings/buildings.config.service";
import { order } from "../empire/orders";
import { finishBuildings } from "../jobs/production";
import { basicOutpostSteps } from "./basicOutpost";
import { PREDEFINED_TEMPLATES, simulateTemplate } from "./templates.service";

const caps = Object.fromEntries(Object.entries(buildings).map(([type, b]) => [type, b.maxLevel]));
const preset = PREDEFINED_TEMPLATES.find((t) => t.id === "predefined-basic-outpost")!;

it("prioritizes all three producers, then reaches every configured maximum", () => {
  expect(preset.buildings.slice(0, 3)).toEqual([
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
  expect(preset.buildings.indexOf("TRADING_HUB")).toBeLessThan(mineEnd);
  expect(preset.buildings.indexOf("GOVERNMENT_BUILDING")).toBeLessThan(mineEnd);
  expect(preset.buildings.indexOf("PLANETARY_DEFENSE")).toBeLessThan(mineEnd);
});

it("front-loads production and gives the export colony distinct economic targets", () => {
  for (const t of PREDEFINED_TEMPLATES) {
    const first = t.buildings.slice(0, t.buildings.indexOf("SHIPYARD"));
    const level = (type: string) => first.filter(k => k === type).length;
    expect(level("TITANIUM_MINE")).toBe(5);
    expect(level("SILICATE_MINE")).toBe(4);
    expect(level("ISOTOPE_COLLECTOR")).toBeGreaterThanOrEqual(2);
    expect(simulateTemplate(t.buildings, t.ships).errors).toEqual([]);
  }
  const exportPlan = PREDEFINED_TEMPLATES.find(t => t.id === "predefined-industrial-core")!;
  expect(exportPlan.buildings).not.toContain("PLANETARY_DEFENSE");
  expect(exportPlan.buildings.filter(k => k === "SHIPYARD")).toHaveLength(5);
  for (const type of ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR", "STORAGE", "GOVERNMENT_BUILDING", "TRADING_HUB"])
    expect(exportPlan.buildings.filter(k => k === type)).toHaveLength(caps[type as keyof typeof caps]);
});

it("keeps every building affordable within storage as material ratios vary", () => {
  for (const [type, max] of Object.entries(caps)) {
    let last = 0;
    for (let i = 1; i <= max; i++) {
      const { cost } = getBuildingConfig(type, i - 1, i);
      const capacity = storageCapacity(type === "STORAGE" ? i - 1 : caps.STORAGE);
      const total = cost.titanium + cost.silicate + cost.isotope;
      expect(total).toBeGreaterThan(last);
      expect(Math.max(cost.titanium, cost.silicate, cost.isotope)).toBeLessThanOrEqual(capacity);
      expect(cost.silicate).toBeGreaterThan(0);
      expect(cost.titanium).toBeGreaterThan(0);
      last = total;
    }
  }
});

it("finishes from a stranded outpost and a low-housing colony using only local production", async () => {
  const userId = "outpost-owner";
  await prisma.user.create({
    data: {
      id: userId,
      researchedNodes: {
        create: ["PRODUCTION_1", "PLANNING", "AUTO_BUILD", "QUEUE_1", "QUEUE_2", "QUEUE_3"].map(nodeId => ({ nodeId })),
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
      stock: 70,
      free: 500,
      storage: 10000,
      levels: { HOUSING_BLOCK: 2, SHIPYARD: 2, STORAGE: 7, ISOTOPE_COLLECTOR: 4, TRADING_HUB: 2 },
    },
    {
      id: "crowded",
      planId: preset.id,
      stock: 10000,
      free: 157,
      storage: storageCapacity(8),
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
            buildings: {
              create: Object.entries(w.levels).map(([type, level]) => ({ type, level })),
            },
          },
        },
      },
    });
  }
  const ids = worlds.map((w) => w.id);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    // Advance long enough to fund late mine levels at First Light production rates.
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
      vi.setSystemTime(Date.now() + 30 * 86400000);
      await finishBuildings();
      vi.setSystemTime(Date.now() + 30 * 86400000);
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
    expect(planet.storageCapacity).toBe(storageCapacity(caps.STORAGE));
    expect(planet.population).toBeGreaterThan(0);
  }
}, 30000);
