import { expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { buildings, rules, ships } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import { planetProduction } from "../resources/production";
import { getShipConfig } from "../ships/ships.config.service";
import { getBuildingConfig } from "./buildings.config.service";
import { buildingReference, isBuilding } from "./reference";

it("shows the purchase cost and time of every level, including the last", () => {
  for (const key of Object.keys(buildings)) {
    if (!isBuilding(key)) throw Error(key);
    const ref = buildingReference(key);
    expect(ref.rows).toHaveLength(buildings[key].maxLevel);
    ref.rows.forEach((row, i) => {
      const cfg = getBuildingConfig(key, i, i + 1);
      expect(row).toEqual({ level: i + 1, cost: cfg.cost, seconds: cfg.buildTimeInSeconds });
    });
    for (const metric of ref.metrics) expect(metric.values).toHaveLength(ref.maxLevel + 1);
  }
  expect(buildingReference("SHIELD_GENERATOR").requirements).toContainEqual({
    id: "PRODUCTION_1",
    name: "Basic Production",
  });
});

it("counts starting stock space and housing only once and keeps defense and trade effects separate", () => {
  const values = (type: Parameters<typeof buildingReference>[0]) =>
    buildingReference(type).metrics.map((m) => m.values.slice(0, 2));
  expect(values("STORAGE")).toEqual([[4500, 6700]]);
  expect(values("HOUSING_BLOCK")).toEqual([[rules.startingCapacity, rules.startingCapacity + 300]]);
  expect(values("PLANETARY_DEFENSE")).toEqual([
    [0, 2],
    [0, 300],
    [0, 1.5],
  ]);
  expect(values("SHIELD_GENERATOR")).toEqual([[0, 1]]);
  expect(values("TRADING_HUB")).toEqual([
    [0, 10000],
    [0, 5],
  ]);
});
it("matches rounded production for a full day at every mine level", () => {
  const owner = { playerClass: "Harvester", researchedNodes: [{ nodeId: "PRODUCTION_1" }] };
  for (const [type, raw] of [
    ["TITANIUM_MINE", "titanium"],
    ["SILICATE_MINE", "silicate"],
    ["ISOTOPE_COLLECTOR", "isotope"],
  ] as const) {
    const ref = buildingReference(type, owner);
    const [hour, day] = ref.metrics;
    for (let level = 0; level <= ref.maxLevel; level++) {
      const { base, total } = planetProduction([{ type, level }], owner).productionBreakdown[raw];
      expect([
        hour.values[level],
        day.values[level],
        hour.personal?.[level],
        day.personal?.[level],
      ]).toEqual([base, base * 24, total, total * 24]);
    }
  }
});
it("shows ship build times only once a yard can build the hull", () => {
  const ref = buildingReference("SHIPYARD");
  for (const key of Object.keys(ships)) {
    const cfg = getShipConfig(key, 1);
    const hull = ref.hulls.find((h) => h.name === cfg.name)!;
    expect(hull.seconds[cfg.requirements.SHIPYARD - 1]).toBeNull();
    expect(hull.seconds[ref.maxLevel]).toEqual(getShipConfig(key, ref.maxLevel).buildTimeInSeconds);
  }
});
it("serves the viewer's bonuses and rejects unknown building names", async () => {
  await prisma.user.create({ data: { id: "test-user-buildings", playerClass: "Harvester" } });
  const get = (type: string) =>
    request(app)
      .get("/api/buildings/reference/" + type)
      .set("Authorization", "Bearer mock-token");
  const result = await get("TITANIUM_MINE").expect(200);
  expect(result.body.metrics[0].personal[1]).toBeGreaterThan(result.body.metrics[0].values[1]);
  await get("unknown").expect(404);
  await get("constructor").expect(404);
});
