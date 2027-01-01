import { beforeEach, it, expect } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { send, settleFreight, recall, losePort, freightState, capacity } from "./freight";
import { balance, balanceDue, pause } from "./balance";
import { playerState } from "../users/users.service";
import { getTradingState } from "../trading/trading.service";
import { getBuildingConfig } from "../buildings/buildings.config.service";

const userId = "test-user-buildings";
const post = (path: string, data: object) =>
  request(app)
    .post("/api/trading/freight/" + path)
    .send(data);
const stocks = (id: string) => prisma.spaceObject.findUniqueOrThrow({ where: { id } });
const cargo = { titanium: 6000, silicate: 4000, isotope: 0 };
const order = { from: "a", to: "b", requestId: "first", cargo };
const both = { ids: ["a", "b"], role: "both", group: null };
const reports = async () =>
  (await prisma.message.findMany({ where: { recipientId: userId, tags: { has: "freight" } } }))
    .map((m) => JSON.parse(m.body));
async function unlock() {
  await prisma.researchedNode.create({ data: { userId, nodeId: "AUTO_FREIGHT" } });
}
beforeEach(async () => {
  await prisma.user.createMany({ data: [{ id: userId }, { id: "other" }] });
  for (const [x, id] of ["a", "b", "c", "d"].entries()) {
    const n = id === "b" ? 0 : 10000;
    await prisma.spaceObject.create({
      data: {
        id,
        x: x * 15,
        y: 1,
        name: id,
        type: "PLANET",
        titanium: n,
        silicate: n,
        isotope: n,
        planet: {
          create: {
            ownerId: id === "d" ? "other" : userId,
            population: 300,
            buildings: { create: id === "b" ? [] : [{ type: "TRADING_HUB", level: 1 }] },
          },
        },
      },
    });
  }
});
it("dispatches once, books both legs, unloads partially, and records lost overflow", async () => {
  expect([0, 1, 5, 10, 20, 40].map(capacity)).toEqual([0, 10000, 74000, 260000, 1867000, 73439000]);
  const [f, retry] = await Promise.all([send(userId, order), send(userId, order)]);
  expect(f.id).toBe(retry.id);
  expect(+f.arrivesAt - +f.launchedAt).toBe(255000);
  expect(+f.returnsAt - +f.launchedAt).toBe(510000);
  expect(await stocks("a")).toMatchObject({ titanium: 4000, silicate: 6000 });
  expect((await playerState(userId, "a", ""))?.active).toMatchObject({
    population: 300,
    shipments: 1,
  });
  expect((await getTradingState(userId, "a")).availableCapacity).toBe(5);
  expect((await freightState(userId, "a", "b")).destination?.inbound).toEqual(cargo);
  await prisma.spaceObject.update({ where: { id: "b" }, data: { silicate: 9800 } });
  await Promise.all([settleFreight(f.arrivesAt), settleFreight(f.arrivesAt)]);
  expect(await reports()).toMatchObject([{
    type: "FREIGHT_DIVERTED", received: { titanium: 6000, silicate: 200 },
    returning: { silicate: 3800 }, returnsAt: f.returnsAt.toISOString(),
  }]);
  expect(await stocks("b")).toMatchObject({ titanium: 6000, silicate: 10000 });
  expect((await freightState(userId, "a", "b")).origin.free).toBe(0);
  await prisma.spaceObject.update({ where: { id: "a" }, data: { silicate: 9000 } });
  await settleFreight(f.returnsAt);
  await settleFreight(f.returnsAt);
  expect(await reports()).toHaveLength(2);
  expect(await prisma.message.count({ where: { recipientId: userId, isRead: false } })).toBe(2);
  expect(await reports()).toContainEqual(expect.objectContaining({
    type: "FREIGHT_RETURNED",
    received: expect.objectContaining({ silicate: 1000 }),
    lost: expect.objectContaining({ silicate: 2800 }),
  }));
  expect((await freightState(userId, "a", "b")).origin.free).toBe(10000);
  expect(await prisma.freight.findFirst()).toMatchObject({
    phase: "COMPLETE",
    delivered: { silicate: 200 },
    returned: { silicate: 1000 },
    reason: "Destination full · Overflow at home",
  });
});
it("rejects foreign, self, empty, fractional and hubless orders and prevents overbooking", async () => {
  for (const patch of [
    { to: "d" },
    { to: "a" },
    { from: "b", to: "c" },
    { cargo: { ...cargo, silicate: -1 } },
    { cargo: { ...cargo, titanium: 0, silicate: 0 } },
    { cargo: { ...cargo, titanium: 1.5 } },
  ])
    await post("send", { ...order, ...patch }).expect(400);
  const outcomes = await Promise.all([
    post("send", order),
    post("send", {
      ...order,
      requestId: "other",
      to: "c",
      cargo: { titanium: 0, silicate: 0, isotope: 500 },
    }),
  ]);
  expect(outcomes.map((i) => i.status).sort()).toEqual([200, 400]);
  expect(await prisma.freight.count()).toBe(1);
});
it("turns around for elapsed time, preserving cargo until home", async () => {
  const f = await send(userId, order);
  await prisma.freight.update({
    where: { id: f.id },
    data: { launchedAt: new Date(Date.now() - 10000) },
  });
  await expect(recall("other", f.id)).rejects.toThrow();
  const result = await recall(userId, f.id);
  expect(+result.returnsAt - Date.now()).toBeGreaterThan(9000);
  expect((await stocks("a")).titanium).toBe(4000);
  await settleFreight(result.returnsAt);
  expect(await reports()).toMatchObject([{ type: "FREIGHT_RETURNED", received: cargo }]);
  expect((await stocks("a")).titanium).toBe(10000);
  expect((await stocks("b")).titanium).toBe(0);
});
it.each(["a", "b"])("binds trips to the ownership period of %s", async (id) => {
  const f = await send(userId, order);
  await prisma.$transaction((tx) => losePort(tx, id, new Date(+f.launchedAt + 20000)));
  expect(await reports()).toMatchObject([
    id === "a" ? { type: "FREIGHT_LOST", lost: cargo } : { type: "FREIGHT_DIVERTED", returning: cargo },
  ]);
  await settleFreight(f.returnsAt);
  expect((await stocks("b")).titanium).toBe(0);
  expect((await stocks("a")).titanium).toBe(id === "a" ? 4000 : 10000);
});
it("gates automatic freight, previews without spending and leaves 25% capacity free", async () => {
  await post("policy", both).expect(400);
  await unlock();
  const preview = await post("policy", { ...both, preview: true }).expect(200);
  expect(preview.body.count).toBe(1);
  expect(await prisma.freight.count()).toBe(0);
  await post("policy", both).expect(200);
  await pause(userId, true);
  await balanceDue();
  expect(await prisma.freight.count()).toBe(0);
  await pause(userId, false);
  await Promise.all([balanceDue(), balanceDue()]);
  const state = await freightState(userId, "a", "b");
  expect(state.origin.free).toBe(2500);
  expect(state.active).toHaveLength(1);
  expect(state.active[0].cargo).toEqual({ titanium: 2500, silicate: 2500, isotope: 2500 });
  await balance(userId, { ...both, role: "off" });
  expect((await freightState(userId, "a", "b")).freightCheck).toBe(null);
  expect(await prisma.freight.count()).toBe(1);
  await settleFreight(state.active[0].returnsAt);
  expect(await reports()).toEqual([]);
});
it("shares stock below 90% without compounding transfers on each worker check", async () => {
  await unlock();
  await prisma.spaceObject.update({
    where: { id: "a" }, data: { titanium: 6000, silicate: 4200, isotope: 3000 },
  });
  await prisma.spaceObject.update({
    where: { id: "b" }, data: { titanium: 0, silicate: 4000, isotope: 3500 },
  });
  const expected = { titanium: 600, silicate: 100, isotope: 0 };
  const preview = await balance(userId, both, true);
  expect(preview?.examples).toEqual([{ origin: "a", destination: "b", cargo: expected }]);
  expect((await stocks("a")).titanium).toBe(6000);
  await balance(userId, both);
  await balanceDue();
  const trip = await prisma.freight.findFirstOrThrow();
  expect(trip.cargo).toEqual(expected);
  expect(await stocks("a")).toMatchObject({ titanium: 5400, silicate: 4100, isotope: 3000 });
  expect((await balance(userId, both, true))?.count).toBe(0);
  await settleFreight(trip.arrivesAt);
  expect(await stocks("b")).toMatchObject({ titanium: 600, silicate: 4100, isotope: 3500 });
  expect((await balance(userId, both, true))?.examples[0].cargo).toMatchObject({ titanium: 540 });
});

it("protects the local upgrade when sharing and prioritizes a distant build over a refill", async () => {
  await unlock();
  const reserve = getBuildingConfig("TITANIUM_MINE", 16, 17).cost.titanium;
  const plan = await prisma.planetTemplate.create({
    data: { userId, name: "Build", buildings: Array(17).fill("TITANIUM_MINE"), ships: {} },
  });
  for (const id of ["a", "c"]) {
    await prisma.planetBuilding.create({ data: { planetId: id, type: "TITANIUM_MINE", level: 16 } });
    await prisma.planet.update({ where: { id }, data: { planId: plan.id } });
    await prisma.spaceObject.update({
      where: { id }, data: { titanium: id === "a" ? reserve + 289 : 6000, updatedAt: new Date() },
    });
  }
  await balance(userId, { ...both, ids: ["b", "c"], role: "receive" });
  const preview = await balance(userId, { ...both, ids: ["a"], role: "send" }, true);
  expect(preview?.examples).toEqual([
    { origin: "a", destination: "c", cargo: { titanium: 289, silicate: 0, isotope: 0 } },
  ]);
});

it("subtracts production and incoming freight, respects tags and rejects unrelated planets", async () => {
  await unlock();
  await expect(balance(userId, { ...both, group: "missing" })).rejects.toThrow();
  await expect(balance(userId, { ...both, ids: ["d"] })).rejects.toThrow();
  await prisma.spaceObject.update({
    where: { id: "b" },
    data: { titanium: 4800, silicate: 8000, isotope: 8000, updatedAt: new Date() },
  });
  await prisma.planetBuilding.create({ data: { planetId: "b", type: "TITANIUM_MINE", level: 34 } });
  const ids = ["a", "b", "c"];
  expect((await balance(userId, { ...both, ids }, true))?.count).toBe(0);
  await prisma.planetBuilding.deleteMany({ where: { planetId: "b" } });
  await balance(userId, { ...both, ids });
  await balanceDue();
  const rows = await prisma.freight.findMany();
  expect(rows).toHaveLength(1);
  expect(rows[0].cargo).toMatchObject({ titanium: 2200 });
  expect((await balance(userId, { ...both, ids }, true))?.count).toBe(0);
});

it("blocks exports from a siege but allows supplies to enter", async () => {
  await prisma.conquest.create({
    data: { spaceObjectId: "a", initiatorId: "other", conquestPointsRequired: 100 },
  });
  await expect(send(userId, order)).rejects.toThrow("siege");
  await prisma.spaceObject.update({ where: { id: "a" }, data: { titanium: 0, silicate: 0 } });
  await post("send", { ...order, from: "c", to: "a" }).expect(200);
});
it("funds the next planned upgrade first and reserves its cost before exporting", async () => {
  await unlock();
  const plan = await prisma.planetTemplate.create({
    data: { userId, name: "Build", buildings: Array(17).fill("TITANIUM_MINE"), ships: {} },
  });
  await prisma.planetBuilding.createMany({
    data: ["a", "b"].map((planetId) => ({ planetId, type: "TITANIUM_MINE", level: 16 })),
  });
  await prisma.planet.updateMany({ where: { id: { in: ["a", "b"] } }, data: { planId: plan.id } });
  await prisma.spaceObject.update({ where: { id: "b" }, data: { titanium: 5000, isotope: 7000, silicate: 7000 } });
  const quote = await freightState(userId, "a", "b");
  const reserve = getBuildingConfig("TITANIUM_MINE", 16, 17).cost;
  expect(quote.destination?.next?.cost).toMatchObject({
    titanium: reserve.titanium, silicate: reserve.silicate, isotope: reserve.isotope,
  });
  await balance(userId, both);
  await balanceDue();
  const f = await prisma.freight.findFirstOrThrow();
  expect(f.cargo).toEqual({ titanium: 10000 - reserve.titanium, silicate: 0, isotope: 0 });
});
it("keeps freight pools separate and previews 1000 planets in a bounded response", async () => {
  await unlock();
  const tag = await prisma.tag.create({
    data: { userId, name: "West", planets: { connect: [{ id: "b" }] } },
  });
  await balance(userId, { ids: ["b"], role: "receive", group: tag.id });
  await balance(userId, { ids: ["a"], role: "send", group: null });
  await balanceDue();
  expect(await prisma.freight.count()).toBe(0);
  const worlds = Array.from({ length: 1000 }, (_, i) => ({
    id: "test" + i,
    type: "PLANET" as const,
    name: "Test " + i,
    x: i * 10,
    y: 15,
    titanium: i % 2 ? 10000 : 0,
  }));
  await prisma.spaceObject.createMany({ data: worlds });
  const ids = worlds.map((w) => w.id);
  await prisma.planet.createMany({ data: ids.map((id) => ({ id, ownerId: userId })) });
  await prisma.planetBuilding.createMany({
    data: ids.map((planetId) => ({ planetId, type: "TRADING_HUB", level: 1 })),
  });
  const preview = await balance(userId, { ids, role: "both", group: null }, true);
  expect(preview!.count).toBeGreaterThan(450);
  expect(preview!.examples.length).toBe(5);
  expect(JSON.stringify(preview).length).toBeLessThan(1400);
  expect(await prisma.freight.count()).toBe(0);
}, 15000);
it("processes both missed legs on restart at the original arrival time", async () => {
  const f = await send(userId, order);
  await prisma.planetBuilding.create({ data: { planetId: "b", type: "TITANIUM_MINE", level: 24 } });
  await prisma.spaceObject.update({ where: { id: "b" }, data: { updatedAt: f.launchedAt } });
  await settleFreight(new Date(+f.launchedAt + 3600000));
  const trip = await prisma.freight.findUniqueOrThrow({ where: { id: f.id } });
  expect(trip).toMatchObject({ phase: "COMPLETE", delivered: cargo, reason: null });
  expect(await prisma.message.findFirstOrThrow({ where: { recipientId: userId } })).toMatchObject({
    tags: ["freight", "activity"], isRead: true,
  });
  expect(await reports()).toMatchObject([{
    type: "FREIGHT_DELIVERED", received: cargo,
    origin: { name: "a", x: 0, y: 1 }, target: { name: "b", x: 15, y: 1 },
  }]);
  expect((await stocks("b")).titanium).toBe(10000);
});
