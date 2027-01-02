import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { colony } from "../../tests/colony";
import { getShipConfig } from "../ships/ships.config.service";
import { getBuildingConfig } from "../buildings/buildings.config.service";
import { holdings } from "../empire/holdings";
import { balance, propose } from "./balance";
import { prepare, settleFreight } from "./freight";
import { Work } from "./priorities";
import { empty } from "../mining/rules";

const userId = "Aster";
const fighter = getShipConfig("FIGHTER", 1).cost.titanium;
const now = new Date("2031-02-01T10:00:00.000Z");
const at = (seconds: number) => new Date(+now + seconds * 1000);
const preview = () => balance(userId, { ids: ["Sol"], role: "send", group: null }, true);
const ore = (titanium: number) => ({ ...empty(), titanium });
const setStock = (id: string, titanium: number) =>
  prisma.spaceObject.update({ where: { id }, data: { titanium, updatedAt: now } });
const plan = async (id: string, buildings: string[], ships: Record<string, number>) => {
  const template = await prisma.planetTemplate.create({
    data: { userId, name: id, buildings, ships },
  });
  await prisma.planet.update({ where: { id }, data: {
    planId: template.id, autoBuild: !!buildings.length, autoShips: !!Object.keys(ships).length,
  } });
};
const queue = (planetId: string, seconds: number) => prisma.buildingQueue.create({ data: {
  planetId, buildingType: "STORAGE", targetLevel: 1, position: 0, status: "BUILDING",
  startedAt: now, finishedAt: at(seconds), durationSec: seconds,
  costTitanium: 1000, costSilicate: 500, costIsotope: 200, costFlux: 0,
} });

beforeEach(async () => {
  vi.setSystemTime(now);
  await colony("Sol", userId, 10, {}, { TRADING_HUB: 1 });
  await colony("Luna", userId, 28, {}, { SHIPYARD: 1 });
  await colony("Near", userId, 11);
  await prisma.researchedNode.createMany({ data: ["AUTO_FREIGHT", "AUTO_BUILD", "AUTO_SHIPS"]
    .map((nodeId) => ({ userId, nodeId })) });
  await prisma.planet.updateMany({ data: { freightRole: "receive" } });
  await prisma.planet.update({ where: { id: "Sol" }, data: { freightRole: "send" } });
  await prisma.user.update({ where: { id: userId }, data: { freightCheck: now } });
  await setStock("Near", 0);
  await setStock("Luna", 0);
});
afterEach(() => { vi.useRealTimers(); });

it("shares stock from an hour of prepaid work to cover a ten-minute deadline without idling the donor", async () => {
  await prisma.planetBuilding.create({ data: { planetId: "Sol", type: "TITANIUM_MINE", level: 1 } });
  await plan("Sol", ["TITANIUM_MINE", "TITANIUM_MINE"], {});
  await plan("Luna", ["SILICATE_MINE"], {});
  await queue("Sol", 3600);
  await queue("Luna", 600);
  const target = getBuildingConfig("SILICATE_MINE", 0, 1).cost.titanium;
  await setStock("Sol", target);
  expect((await preview())?.examples[0]).toMatchObject({
    origin: "Sol", destination: "Luna", reason: "Silicate Mine 1", cargo: ore(target),
  });
  expect(await prisma.freight.count()).toBe(0);
  await balance(userId);
  const shipment = await prisma.freight.findFirstOrThrow();
  expect(shipment).toMatchObject({ cargo: ore(target), arrivesAt: at(300), automatic: true });
  expect((await preview())?.count).toBe(0);
  await settleFreight(at(300));
  await settleFreight(at(300));
  const stocks = await prisma.spaceObject.findMany({ where: { id: { in: ["Sol", "Luna"] } } });
  expect(stocks.reduce((n, p) => n + p.titanium, 0)).toBe(target);
  await setStock("Sol", target);
  await setStock("Luna", 0);
  await prisma.buildingQueue.updateMany({ where: { planetId: "Sol" }, data: { finishedAt: at(1) } });
  expect((await preview())?.waiting).toMatch(/Reserved for local/);
});

it("accounts for home, deployed and remaining paid ships and for pending yard completion", async () => {
  await plan("Luna", [], { FIGHTER: 5 });
  await prisma.planetShip.create({ data: { planetId: "Luna", type: "FIGHTER", count: 1 } });
  await prisma.fleetMovement.create({ data: {
    userId, originId: "Luna", targetId: "Sol", arrivalTime: at(100), missionType: "SUPPORT",
    ships: { create: { type: "FIGHTER", count: 1 } },
  } });
  const row = { planetId: "Luna", shipType: "FIGHTER", costTitanium: fighter, costSilicate: 300,
    costIsotope: 50, durationSec: 300 };
  await prisma.shipQueue.createMany({ data: [
    { ...row, position: 0, quantity: 2, completedCount: 1, startedAt: now, status: "BUILDING" },
    { ...row, position: 1, quantity: 1, status: "PENDING" },
  ] });
  expect((await preview())?.examples[0]).toMatchObject({
    destination: "Luna", cargo: ore(fighter), reason: "Shipyard · Fighter ×1",
  });
  // A delivery at 500 seconds covers the 600-second yard, but one at 900 does not.
  await prisma.marketOffer.create({ data: { requestId: "payment", makerId: userId, makerName: userId,
    sourceId: "Luna", sourceName: "Luna", give: "isotope", giveAmount: 200, want: "titanium",
    wantAmount: fighter, maxSeconds: 1000, phase: "TRANSIT", arrivesAt: at(500) } });
  expect((await preview())?.examples[0]?.reason).toBeUndefined();
  await prisma.marketOffer.updateMany({ data: { arrivesAt: at(900) } });
  expect((await preview())?.examples[0]?.reason).toContain("Fighter");
  await prisma.marketOffer.updateMany({ data: { arrivesAt: at(150) } });
  await prisma.shipQueue.deleteMany();
  expect((await preview())?.examples[0]?.cargo).toEqual(ore(fighter));
});

it("respects automation, housing, class, research, siege and material storage", async () => {
  await plan("Luna", [], { FIGHTER: 1 });
  expect((await preview())?.examples[0]?.reason).toContain("Fighter");
  for (const data of [{ autoShips: false }, { autoShips: true, population: 0 },
    { population: 100, storageCapacity: 100 }]) {
    await prisma.planet.update({ where: { id: "Luna" }, data });
    expect((await preview())?.examples[0]?.reason).toBeUndefined();
  }
  await prisma.planet.update({ where: { id: "Luna" }, data: { storageCapacity: 10000 } });
  await prisma.planetBuilding.updateMany({ where: { planetId: "Luna" }, data: { level: 5 } });
  for (const ship of ["BATTLESHIP", "EXCAVATOR"]) {
    await prisma.planetTemplate.updateMany({ data: { ships: { [ship]: 1 } } });
    expect((await preview())?.examples[0]?.reason).toBeUndefined();
  }
  await prisma.planetTemplate.updateMany({ data: { ships: { FIGHTER: 1 } } });
  await prisma.user.create({ data: { id: "Other" } });
  await prisma.conquest.create({ data: { spaceObjectId: "Luna", initiatorId: "Other", conquestPointsRequired: 25 } });
  expect((await preview())?.examples[0]?.reason).toBeUndefined();
});

it("splits a combined shortage across two donors without paying twice or sending filler", async () => {
  await plan("Luna", ["TITANIUM_MINE"], { FIGHTER: 1 });
  await setStock("Luna", 100);
  await setStock("Sol", 100);
  await colony("Far", userId, 49, {}, { TRADING_HUB: 1 });
  await prisma.planet.update({ where: { id: "Far" }, data: { freightRole: "send" } });
  await setStock("Far", 100);
  await balance(userId);
  const shipments = await prisma.freight.findMany();
  const building = getBuildingConfig("TITANIUM_MINE", 0, 1).cost;
  expect(shipments).toHaveLength(2);
  expect(shipments.every((f) => f.destinationId === "Luna")).toBe(true);
  expect(shipments.reduce((n, f) => n + (f.cargo as { titanium: number }).titanium, 0))
    .toBe(fighter + building.titanium - 100);
});

it("reduces total projected idle minutes versus stock balancing on the same fixtures", async () => {
  const { rows } = await holdings(userId, prisma, undefined, now);
  const luna = rows.find((p) => p.id === "Luna")!;
  const jobs = [{ name: "Yard", deadline: 0, cost: ore(600) },
    { name: "Mine", deadline: 600, cost: ore(100) }];
  const work = new Work(luna, jobs);
  work.expect(1200, ore(700));
  const baseline = propose(prepare(structuredClone(rows), [], []), [], now, userId);
  const priority = propose(prepare(rows, [], []), [], now, userId, new Map([["Luna", work]]));
  expect(baseline.outgoing[0].destinationId).toBe("Near");
  expect(priority.outgoing[0].destinationId).toBe("Luna");
  const idleMinutes = (plan: typeof priority) => {
    const loads = plan.outgoing.filter((f) => f.destinationId === "Luna");
    const start = (cost: number) => loads.some((f) => (f.cargo as { titanium: number }).titanium >= cost)
      ? 300 : 1200;
    return (start(600) + Math.max(0, start(700) - 600)) / 60;
  };
  expect(idleMinutes(baseline)).toBe(30);
  expect(idleMinutes(priority)).toBe(5);
});

it("skips a shipment that arrives after local production covers a shortage", async () => {
  await plan("Luna", ["TITANIUM_MINE", "TITANIUM_MINE"], {});
  await prisma.planetBuilding.create({ data: { planetId: "Luna", type: "TITANIUM_MINE", level: 1 } });
  await prisma.planet.update({ where: { id: "Near" }, data: { freightRole: "off" } });
  const price = getBuildingConfig("TITANIUM_MINE", 1, 2).cost.titanium;
  await setStock("Luna", price - 5);
  expect((await preview())?.count).toBe(0);
});

it("keeps a thousand participating worlds bounded and gives each hub a single useful route", async () => {
  const { rows } = await holdings(userId, prisma, undefined, now);
  const sol = rows.find((p) => p.id === "Sol")!;
  const luna = rows.find((p) => p.id === "Luna")!;
  const group = Array.from({ length: 1000 }, (_, i) =>
    ({ ...(i % 2 ? luna : sol), id: "world" + i, x: i * 10, y: 1 }));
  const work = new Map(group.filter((p) => p.freightRole === "receive").map((p) =>
    [p.id, new Work(p, [{ name: "Shipyard", cost: ore(200), deadline: 0 }])]));
  const result = propose(prepare(group, [], []), [], now, userId, work);
  expect(result.outgoing.length).toBeGreaterThan(450);
  expect(new Set(result.outgoing.map((f) => f.originId)).size).toBe(result.outgoing.length);
  expect(new Set(result.outgoing.map((f) => f.destinationId)).size).toBe(result.outgoing.length);
  expect(result.outgoing.every((f) => (f.cargo as { titanium: number }).titanium === 200)).toBe(true);
}, 10000);

it("does not duplicate a complete planned load with an earlier partial delivery", async () => {
  await plan("Luna", [], { FIGHTER: 1 });
  await setStock("Sol", 100);
  await colony("Far", userId, 50, {}, { TRADING_HUB: 1 });
  await prisma.planet.update({ where: { id: "Far" }, data: { freightRole: "send" } });
  await setStock("Far", fighter);
  await balance(userId);
  const routes = await prisma.freight.findMany({ where: { destinationId: "Luna" } });
  expect(routes).toMatchObject([{ originId: "Far", cargo: ore(fighter) }]);
});
