import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { getBuildingConfig } from "../buildings/buildings.config.service";
import { JobService } from "../jobs/job.service";
import { getTradingState } from "../trading/trading.service";
import { getUserState } from "../users/users.service";
import { getPlanetState } from "../planets/planets.service";
import { ResourceService } from "./resourc.service";
import { hourlyOutput, planetProduction } from "./production";

it("reports one base amount at every completed level", () => {
  for (const type of ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"] as const) {
    for (let level = 1; level <= 40; level++) {
      const { sources, total, base } = hourlyOutput(type, level);
      expect(base).toBe(getBuildingConfig(type, level, level).production);
      expect(total).toBe(base);
      expect(sources).toHaveLength(0);
    }
  }
});

it("adds each eligible bonus once and skips unbuilt producers", () => {
  const levels = [
    { type: "TITANIUM_MINE", level: 20 },
    { type: "SILICATE_MINE", level: 1 },
  ];
  const researchedNodes = ["HARVESTER_PROD", "PRODUCTION_1", "PRODUCTION_2", "OTHER"].map((nodeId) => ({
    nodeId,
  }));
  const { production, productionBreakdown } = planetProduction(levels, {
    playerClass: "Harvester",
    researchedNodes,
  });
  expect(productionBreakdown.titanium.base).toBe(460051);
  expect(productionBreakdown.titanium.sources.map((s) => s.amount)).toEqual([69008, 4601, 9201, 27603]);
  expect(production).toEqual({ titanium: 570464, silicate: 14880, isotope: 0 });
  expect(productionBreakdown.isotope.sources).toEqual([]);
  expect(
    planetProduction(levels, { playerClass: "Commander", researchedNodes }).production.silicate,
  ).toBe(12360);
  expect(hourlyOutput("SILICATE_MINE", 1, [{ label: "Penalty", percent: -5 }]).total).toBe(11400);
});

it("settles earlier hours before research and applies new rates across colonies and trading", async () => {
  const userId = "producer";
  await prisma.user.create({
    data: {
      id: userId,
      playerClass: "Harvester",
      researchQueue: {
        create: {
          nodeId: "PRODUCTION_1",
          status: "BUILDING",
          costFlux: 50,
          durationSec: 60,
          startedAt: new Date(Date.now() - 61000),
          finishedAt: new Date(Date.now() - 1000),
        },
      },
    },
  });
  for (const id of ["a", "b"]) {
    await prisma.spaceObject.create({
      data: {
        id,
        name: id,
        type: "PLANET",
        titanium: 0,
        updatedAt: new Date(Date.now() - 3600000),
        planet: {
          create: {
            ownerId: userId,
            storageCapacity: 100000,
            buildings: { create: { type: "TITANIUM_MINE", level: 1 } },
          },
        },
      },
    });
  }
  await new JobService().processCompletedResearch();
  const user = await getUserState(userId);
  expect(user?.planets.map((p) => p.production.titanium)).toEqual([16704, 16704]);
  for (const p of user!.planets) {
    expect(p.titanium).toBeCloseTo(16560, -2);
    expect((await getPlanetState(userId, p.id))?.production.titanium).toBe(16704);
  }
  await prisma.spaceObject.update({
    where: { id: "a" },
    data: { titanium: 0, updatedAt: new Date(Date.now() - 3600000) },
  });
  expect((await getTradingState(userId, "a")).planetResources.titanium).toBeCloseTo(16704, -2);
  expect((await ResourceService.sync("a")).spaceObject.titanium).toBeCloseTo(16704, -2);
});
