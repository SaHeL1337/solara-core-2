import { beforeEach, expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { TechtreeService } from "../techtree/techtree.service";

const userId = "test-user-buildings";
const trade = (body: object) => request(app).post("/api/trading/flux").send(body);
const state = async () => (await request(app).get("/api/trading?planetId=a").expect(200)).body;

beforeEach(async () => {
  await prisma.user.createMany({ data: [{ id: userId, flux: 45 }, { id: "other" }] });
  for (const id of ["a", "b", "c", "d"]) {
    await prisma.spaceObject.create({
      data: {
        id,
        name: id,
        type: "PLANET",
        titanium: 10000,
        silicate: 10000,
        isotope: id === "b" ? 2050 : 10000,
        planet: {
          create: {
            ownerId: id === "c" ? "other" : userId,
            buildings: { create: { type: "TRADING_HUB", level: id === "d" ? 0 : 1 } },
          },
        },
      },
    });
  }
});

it("credits research immediately, leaves other colonies alone and restores only capacity", async () => {
  const receipt = await trade({ planetId: "a", fluxAmount: 5 }).expect(200);
  expect(receipt.body.data).toEqual({ totalFluxGained: 5, flux: 50 });
  const snapshot = await state();
  expect(snapshot).toMatchObject({
    availableCapacity: 0,
    totalCapacity: 5,
    maxFlux: 0,
    planetResources: { titanium: 5000, silicate: 5000, isotope: 5000 },
    recoveries: [{ fluxGained: 5 }],
    recentTrades: [{ fluxGained: 5 }],
  });
  expect(snapshot.hubs).toMatchObject([
    { planetId: "a", maxFlux: 0 },
    { planetId: "b", maxFlux: 2 },
  ]);
  await TechtreeService.startResearch(userId, "PRODUCTION_1");
  await prisma.fluxTrade.updateMany({ data: { completesAt: new Date(0) } });
  expect(await state()).toMatchObject({ availableCapacity: 5, maxFlux: 5, recoveries: [] });
  expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).flux).toBe(49);
});

it("keeps historical cooldowns in Flux and ignores global volume", async () => {
  await prisma.fluxTrade.create({
    data: {
      userId,
      planetId: "a",
      titaniumSpent: 2000,
      silicateSpent: 2000,
      isotopeSpent: 2000,
      fluxGained: 1,
      capacityUsed: 6000,
      multiplier: 2,
      tradeDurationSec: 300,
      completesAt: new Date(Date.now() + 300000),
    },
  });
  expect(await state()).toMatchObject({
    availableCapacity: 4,
    costPerFlux: { titanium: 1000, silicate: 1000, isotope: 1000 },
  });
});

it("executes only the reviewed amounts and rolls back an invalid batch", async () => {
  const first = { planetId: "a", fluxAmount: 2 };
  await trade({ orders: [first, { planetId: "b", fluxAmount: 3 }] }).expect(400);
  await trade({ orders: [first, first] }).expect(400);
  await trade({ orders: [first, { planetId: "c", fluxAmount: 1 }] }).expect(400);
  await trade({ planetId: "d", fluxAmount: 1 }).expect(400);
  await trade({ planetId: "a", fluxAmount: 1.9 }).expect(400);
  expect(await prisma.fluxTrade.count()).toBe(0);
  const result = await trade({ orders: [first, { planetId: "b", fluxAmount: 1 }] }).expect(200);
  expect(result.body.data.totalFluxGained).toBe(3);
  expect(await state()).toMatchObject({ planetResources: { titanium: 8000 }, availableCapacity: 3 });
});

it("serializes simultaneous orders against the same hub", async () => {
  const order = { planetId: "a", fluxAmount: 4 };
  const results = await Promise.all([trade(order), trade(order)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  expect(await state()).toMatchObject({ availableCapacity: 1, planetResources: { titanium: 6000 } });
});
