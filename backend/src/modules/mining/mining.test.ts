import { it, expect, vi } from "vitest";
import { project } from "../bots/observe";
import { getObjectsInBounds, getSpaceObjectResources } from "../map/map.service";
import { colony } from "../../tests/colony";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { fleetService } from "../fleet/fleet.service";
import { jobService } from "../jobs/job.service";
import { statisticsService } from "../statistics/statistics.service";
import { settle, advanceMining, initializeFieldTimers, loadOre, recallMining } from "./mining.service";
import { asteroidSlots } from "../map/map.generator";
import { maintainFields } from "./spawn";
import {
  empty,
  extract,
  forecastDepletion,
  minute,
  total,
  equipment,
  discovery,
  delay,
  deposit,
  split,
  nearlyEmpty,
} from "./rules";

const user = "test-user-buildings";
async function world(size = 10000) {
  for (const [id, x] of [
    [user, 0],
    ["rival", 1],
  ] as const) {
    await prisma.user.create({ data: { id, isSetupComplete: true, displayName: id, flux: 0 } });
    await prisma.spaceObject.create({
      data: {
        type: "PLANET",
        x,
        y: 1,
        id,
        name: id,
        planet: { create: { ownerId: id, ships: { create: { type: "MINER", count: 50 } } } },
      },
    });
  }
  await prisma.spaceObject.create({
    data: {
      id: "field",
      name: "Field",
      x: 20,
      y: 1,
      type: "ASTEROID",
      titanium: size / 2,
      silicate: size / 4,
      isotope: size / 4,
      asteroid: { create: { composition: "Mixed", rarity: 2, initial: size, reserve: size / 10 } },
    },
  });
}
async function send(id: string, count: number, arrival: number) {
  const f = await fleetService.dispatchFleet(id, id, "field", "MINE", { MINER: count });
  return prisma.fleetMovement.update({
    where: { id: f.id },
    data: {
      startTime: new Date(arrival - 20000),
      arrivalTime: new Date(arrival),
      operateAt: new Date(arrival),
    },
  });
}
const get = (id: string) =>
  prisma.fleetMovement.findUniqueOrThrow({ where: { id }, include: { resources: true } });
const amount = async (id: string) => total(loadOre((await get(id)).resources));
it("shares deposits proportionally, honors arrival times and caps cargo even after missed ticks", () => {
  const rig = (n: number, t = 0) => ({
    arrivalTime: new Date(t),
    miningRate: n * 250,
    cargoLimit: n * 1000,
    load: empty(),
    recovery: false,
  });
  const a = rig(2),
    b = rig(4, minute),
    c = rig(1, 4 * minute);
  const stock = { titanium: 1600, silicate: 800, isotope: 800 };
  expect(extract(stock, 200, [a, b, c], 5 * minute)).toBe(160020);
  expect(total(a.load)).toBe(1333);
  expect(total(b.load)).toBe(1667);
  expect(total(c.load)).toBe(150);
  expect(total(stock)).toBe(50);
  expect(split(2, [1, 1, 1]).reduce((a, b) => a + b)).toBe(2);
});
it("keeps cargo consistent through concurrent ticks, recall and a single delivery", async () => {
  await world();
  const now = Date.now();
  const f = await send(user, 4, now - minute),
    g = await send("rival", 8, now - minute);
  await Promise.all([advanceMining(new Date(now)), advanceMining(new Date(now))]);
  expect(await amount(f.id)).toBe(96);
  expect(await amount(g.id)).toBe(192);
  expect((await get(f.id)).status).toBe("OPERATING");
  expect(await recallMining("rival", f.id)).toBe(false);
  expect(await recallMining(user, f.id)).toBe(true);
  expect(await recallMining(user, f.id)).toBe(false);
  const back = await get(f.id);
  expect(+back.returnArrivalTime! - +back.departedAt!).toBe(20000);
  await prisma.fleetMovement.update({
    where: { id: f.id },
    data: { returnArrivalTime: new Date(Date.now() - 100) },
  });
  await Promise.all([jobService.processFleetMovements(), jobService.processFleetMovements()]);
  expect(await prisma.message.count({ where: { recipientId: user } })).toBe(1);
  const report = await prisma.message.findFirstOrThrow({ where: { recipientId: user } });
  expect(report).toMatchObject({ isRead: true, tags: ["mining", "report", "activity"] });
  expect(JSON.parse(report.body)).toMatchObject({
    type: "MINING_DELIVERY",
    planet: { id: user, name: user, x: 0, y: 1 },
    contested: true,
    x: 20,
    y: 1,
  });
  expect((await prisma.planetShip.findFirstOrThrow({ where: { planetId: user } })).count).toBe(50);
  const stats = await statisticsService.getDailyStatistics(user);
  expect(stats.days[29].mining).toMatchObject({
    rare: 1,
    capacity: 480,
    loaded: await amount(f.id),
  });
  const records = await request(app).get("/api/statistics/miners").expect(200);
  expect(records.body.data[1].mine).toBe(true);
});
it("distinguishes empty holds from a delivery lost to storage limits", async () => {
  await world();
  const now = Date.now();
  const emptyFleet = await send(user, 1, now);
  const loaded = await send("rival", 1, now);
  await prisma.planet.update({ where: { id: "rival" }, data: { storageCapacity: 500 } });
  await prisma.fleetMovement.updateMany({
    data: { status: "RETURNING", returnArrivalTime: new Date(now - 1) },
  });
  await prisma.fleetResource.create({
    data: { fleetMovementId: loaded.id, type: "TITANIUM", amount: 25 },
  });
  await jobService.processFleetMovements();
  for (const f of [emptyFleet, loaded]) {
    const report = await prisma.message.findFirstOrThrow({ where: { recipientId: f.userId } });
    expect(report.isRead).toBe(false);
    expect(report.tags).not.toContain("activity");
    const body = JSON.parse(report.body);
    expect(body.message).toMatch(f.id === emptyFleet.id ? /collect/ : /storage/);
    expect(body.collected.titanium).toBe(f.id === emptyFleet.id ? 0 : 25);
    expect(body.addition).toEqual(empty());
  }
});
it("warns about the exact amount of cargo lost on a partial delivery", async () => {
  await world();
  const now = Date.now();
  const loaded = await send(user, 1, now);
  await prisma.planet.update({ where: { id: user }, data: { storageCapacity: 510 } });
  await prisma.fleetMovement.update({
    where: { id: loaded.id },
    data: {
      status: "RETURNING",
      returnArrivalTime: new Date(now - 1),
      resources: { create: { type: "TITANIUM", amount: 25 } },
    },
  });
  await jobService.processFleetMovements();
  const { body } = await request(app).get("/api/messages").expect(200);
  expect(body).toMatchObject([{ title: "Storage overflow · 15 ore lost", isRead: false }]);
});
it("reserves finite debris for inbound miners, forbids new orders and respawns elsewhere", async () => {
  await world(120);
  const now = Date.now();
  const f = await send(user, 10, now),
    late = await send("rival", 2, now + minute);
  await advanceMining(new Date(now + 30000));
  expect(await amount(f.id)).toBe(108);
  expect((await get(late.id)).status).toBe("EN_ROUTE");
  await expect(send(user, 1, now)).rejects.toThrow("depleted");
  await advanceMining(new Date(now + minute + 1000));
  expect((await get(late.id)).status).toBe("OPERATING");
  const debris = (await request(app).get("/api/map/objects/field/mining").expect(200)).body.data;
  expect(debris.players).toEqual([]);
  expect(debris.field).toMatchObject({ fleets: 0, miners: 0, commanders: 0, rate: 0, contested: false });
  await advanceMining(new Date(now + minute + 20000));
  expect((await get(late.id)).status).toBe("RETURNING");
  expect(await amount(late.id)).toBe(12);
  await maintainFields(new Date(now + 300 * minute));
  const field = await prisma.spaceObject.findFirstOrThrow({ where: { type: "ASTEROID" } });
  expect(field.id).not.toBe("field");
  expect([field.x, field.y]).not.toEqual([20, 1]);
});
it("limits dispatch to real miners, snapshots research, and exposes field forecasts", async () => {
  await world();
  await expect(
    fleetService.dispatchFleet(user, user, "rival", "MINE", { MINER: 1 }),
  ).rejects.toThrow();
  await expect(
    fleetService.dispatchFleet(user, user, "field", "MINE", { SCANNER: 1 }),
  ).rejects.toThrow();
  await expect(
    fleetService.dispatchFleet(user, user, "field", "MINE", { MINER: 1.5 }),
  ).rejects.toThrow();
  expect(equipment(["EXCAVATION", "COMPRESSION"], "Harvester").MINER).toMatchObject({
    rate: 36,
    capacity: 150,
  });
  const ships = await request(app).get("/api/ships/ships?planetId=" + user).expect(200);
  expect(ships.body.data.available.MINER.description).toContain("24 units per minute");
  expect(ships.body.data.available.MINER.distancePerSecond).toBe(0.05);
  const f = await send(user, 2, Date.now() - minute);
  await advanceMining();
  const { body } = await request(app).get("/api/map/objects/field/resources").expect(200);
  expect(body.data.field.miners).toBe(2);
  expect(body.data.field.available).toBe(9000 - (await amount(f.id)));
  expect(body.data.field.depletion).toBeNull();
});
it("uses cumulative Flux rolls without rewarding fleet splitting", () => {
  const one = discovery(0, 20000, 2, () => 0.05);
  const half = discovery(0, 5000, 2, () => 0.05);
  expect(discovery(half.points, 15000, 2, () => 0.05)).toEqual(one);
  expect(one.flux).toBeGreaterThan(0);
  expect(deposit(() => 0.999).rarity).toBe(4);
  expect(deposit(() => 0.1, true).initial).toBe(66240);
});
it("keeps wild deposits stable and scales local supply by distinct owners", () => {
  const count = (x: number) => asteroidSlots({ x, y: 380 }, 0);
  const samples = Array.from({ length: 2000 }, (_, x) => count(x));
  expect(samples).toEqual(samples.map((_, x) => count(x)));
  const coverage = samples.filter(Boolean).length / samples.length;
  expect(coverage).toBeGreaterThan(0.35);
  expect(coverage).toBeLessThan(0.47);
  const slots = samples.map((_, x) => asteroidSlots({x, y:380},1));
  expect(slots.filter(n=>n===2).length/slots.length).toBeCloseTo(0.3,1);
  expect(slots.every((n,x)=>asteroidSlots({x,y:380},3)===n+2)).toBe(true);
  expect(asteroidSlots({x:1,y:2},10)).toBe(6);
  expect(deposit(()=>0).initial).toBe(2400);
  expect([0, 0.8, 0.925, 0.975, 0.995].map((n) => deposit(() => n).rarity)).toEqual([
    0, 1, 2, 3, 4,
  ]);
  expect(delay(0, () => 0)).toBe(30 * minute);
  expect(delay(4, () => 1)).toBe(900 * minute);
});
it("opens only one regional belt and waits for cooldown after it disperses", async () => {
  await world();
  await prisma.spaceObject.create({
    data: {
      id: "star",
      type: "STAR",
      name: "Sun",
      x: 5,
      y: 4,
      primaryOf: { create: { stellarClass: "RED_DWARF" } },
    },
  });
  await prisma.spaceObject.update({ where: { id: user }, data: { systemId: "star" } });
  const now = Date.now();
  await maintainFields(new Date(now));
  await maintainFields(new Date(now));
  const belts = () => prisma.asteroid.count({ where: { rarity: 5, depletedAt: null } });
  expect(await belts()).toBe(1);
  const local = () => prisma.asteroid.findMany({ where: { object: { systemId: "star" } } });
  const first = await local();
  expect(first).toHaveLength(2);
  await prisma.asteroid.update({
    where: { id: first[0].id },
    data: { depletedAt: new Date(now), respawnAt: new Date(now + 60 * minute) },
  });
  await maintainFields(new Date(now + 59 * minute));
  expect((await local()).find(a=>a.id===first[0].id)?.depletedAt).toEqual(new Date(now));
  await maintainFields(new Date(now + 60 * minute));
  const next = await local();
  expect(next).toHaveLength(2);
  expect(next.map(a=>a.id)).not.toContain(first[0].id);
  expect(next.map(a=>a.id)).toContain(first[1].id);
  await advanceMining(new Date(now + 91 * minute));
  await maintainFields(new Date(now + 809 * minute));
  expect(await belts()).toBe(0);
  await maintainFields(new Date(now + 811 * minute));
  expect(await belts()).toBe(1);
});

it("rejects orders after actual exhaustion even before the next worker tick", async () => {
  await world(120);
  await send(user, 10, Date.now() - minute);
  await expect(send("rival", 1, Date.now())).rejects.toThrow("depleted");
});
it("uses credited ore, staggered starts and finite holds to find the last mineable millisecond", () => {
  const rigs = [
    { start: 15000, rate: 60, carry: 300000, room: 20 },
    { start: 40000, rate: 30, carry: 0, room: 15 },
  ];
  expect(forecastDepletion(30, rigs, 0, 15000)).toBe(60000);
  expect(forecastDepletion(36, rigs, 0, 15000)).toBeNull();
  expect(forecastDepletion(21, rigs, 2, 15000)).toBe(30000);
});

it("checks actual speed and exact arrival against visible depletion and expiry before charging", async () => {
  const now = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  try {
    await world(200); // 180 mineable at 48/min, exhausted 225s after arrival.
    await prisma.spaceObject.update({ where: { id: "field" }, data: { x: 10 } });
    await prisma.planetShip.create({ data: { planetId: user, type: "EXCAVATOR", count: 2 } });
    const dispatch = (ships: Record<string, number> = { MINER: 1 }) =>
      request(app).post("/api/fleet/dispatch").send({ originId: user, targetId: "field", missionType: "MINE", ships });
    const info = async () => (await getSpaceObjectResources("field", user)).field!;
    const rival = await send("rival", 2, now + 1000);
    expect((await info()).depletion).toBeNull();
    await prisma.fleetMovement.update({
      where: { id: rival.id }, data: { arrivalTime: new Date(now - 25000) },
    });
    await advanceMining();
    expect((await info()).depletion).toBe(now + 200000);
    const stats = await statisticsService.getDailyStatistics(user);
    for (const ms of [0, 1]) {
      vi.setSystemTime(now + ms);
      const rejected = await dispatch().expect(400);
      expect(rejected.body.error).toBe("Too late · Depleted before arrival");
    }
    await dispatch({ MINER: 1, EXCAVATOR: 1 }).expect(400);
    expect(await prisma.fleetMovement.count({ where: { userId: user } })).toBe(0);
    expect((await prisma.planetShip.findFirstOrThrow({ where: { planetId: user, type: "MINER" } })).count).toBe(50);
    expect((await statisticsService.getDailyStatistics(user)).days).toEqual(stats.days);
    const fast = await dispatch({ EXCAVATOR: 1 }).expect(201);
    expect(Date.parse(fast.body.data.arrivalTime)).toBe(now + 160001);
    expect(await recallMining("rival", rival.id)).toBe(true);
    // The viewer's own inbound Excavator now determines depletion.
    const expiry = (await info()).depletion!;
    expect(expiry).toBe(now + 160001 + 80000);
    vi.setSystemTime(expiry - 200000);
    await dispatch().expect(400);
    vi.setSystemTime(expiry - 200001);
    await dispatch().expect(201);
    await prisma.fleetMovement.updateMany({ data: { status: "RETURNING" } });
    await prisma.asteroid.update({ where: { id: "field" }, data: { expiresAt: new Date(expiry) } });
    expect((await info()).expiresAt).toBeNull();
    await prisma.asteroid.update({ where: { id: "field" }, data: { rarity: 5 } });
    for (const ms of [0, 1]) {
      vi.setSystemTime(expiry - 200000 + ms);
      expect((await dispatch().expect(400)).body.error).toBe("Too late · Expires before arrival");
    }
    vi.setSystemTime(expiry - 200001);
    await dispatch().expect(201);
  } finally {
    vi.useRealTimers();
  }
});

it("returns a mixed fleet when its belt expires and rejects flights beyond expiry", async () => {
  await world(100000);
  await prisma.spaceObject.update({ where: { id: "field" }, data: { x: 12 } });
  await prisma.planetShip.create({ data: { planetId: user, type: "EXCAVATOR", count: 1 } });
  const expireAt = (time: number) =>
    prisma.asteroid.update({
      where: { id: "field" },
      data: { rarity: 5, expiresAt: new Date(time) },
    });
  const dispatch = () =>
    fleetService.dispatchFleet(user, user, "field", "MINE", { MINER: 1, EXCAVATOR: 1 });
  await expireAt(Date.now() + 3 * minute);
  await expect(dispatch()).rejects.toThrow("Too late · Expires before arrival");
  await expireAt(Date.now() + 7 * minute);
  const f = await dispatch();
  expect(+f.arrivalTime - +f.startTime).toBe(4 * minute);
  expect(f).toMatchObject({ cargoLimit: 720, miningRate: 144, discoveryWeight: 4 });
  await expireAt(+f.arrivalTime + 3 * minute);
  await advanceMining(new Date(+f.arrivalTime + 5 * minute));
  expect(await amount(f.id)).toBe(432);
  expect((await get(f.id)).status).toBe("RETURNING");
  await expect(dispatch()).rejects.toThrow("depleted");
});

it("hides rival arrivals from players and bots and separates working fleets from commanders", async () => {
  await world(2400);
  await colony("second", user, 12, { MINER: 5 });
  const now = Date.now();
  const read = async () => {
    const url = "/api/map/objects?minX=20&maxX=20&minY=1&maxY=1";
    const map = (await request(app).get(url).expect(200)).body.data[0];
    const resources = (await request(app).get("/api/map/objects/field/resources").expect(200)).body.data;
    const overview = (await request(app).get("/api/map/objects/field/mining").expect(200)).body.data;
    const bot = project(await getObjectsInBounds(20, 20, 1, 1, user), user, now).fields[0];
    return { map, resources, overview, bot };
  };
  const quiet = await read();
  const rival = await send("rival", 25, now + minute);
  expect(await read()).toEqual(quiet);
  expect((await getSpaceObjectResources("field", "rival")).field).toMatchObject({
    fleets: 0, miners: 0, commanders: 0, contested: false,
    demand: [{ start: now + minute, room: 3000, rate: 600 }],
  });
  const mine = await send(user, 1, now + minute);
  const second = await fleetService.dispatchFleet(user, "second", "field", "MINE", { MINER: 2 });
  await prisma.fleetMovement.update({
    where: { id: second.id }, data: { arrivalTime: new Date(now + minute) },
  });
  const travelling = await read();
  expect(travelling.resources.field).toMatchObject({ fleets: 0, miners: 0, commanders: 0, contested: false });
  expect(travelling.resources.field.demand).toHaveLength(2);
  expect(travelling.overview.own.map((f: { id: string }) => f.id).sort()).toEqual([mine.id, second.id].sort());
  await advanceMining(new Date(now + minute));
  const active = await read();
  for (const f of [active.resources.field, active.overview.field, active.map.field, active.bot])
    expect(f).toMatchObject({ fleets: 3, miners: 28, commanders: 2, contested: true, rate: 672 });
  await prisma.$transaction((tx) =>
    settle(tx, "field", new Date(now + minute), { userId: "rival", fleetId: rival.id }),
  );
  expect((await read()).resources.field).toMatchObject({
    fleets: 2, miners: 3, commanders: 1, contested: false,
  });
});

it("shows only on-site commanders, groups their ships and keeps cargo private", async () => {
  await world(100000);
  const now = Date.now();
  await send(user, 1, now - minute);
  await send("rival", 2, now - minute);
  await send("rival", 3, now - minute);
  const inbound = await send("rival", 6, now + minute);
  await advanceMining(new Date(now));
  const read = async () =>
    (await request(app).get("/api/map/objects/field/mining").expect(200)).body.data;
  const data = await read();
  expect(data.players).toEqual([
    { name: user, mine: true, miners: 1, excavators: 0, rate: 24 },
    { name: "rival", mine: false, miners: 5, excavators: 0, rate: 120 },
  ]);
  expect(data.own).toHaveLength(1);
  expect(data.own[0].resources.length).toBeGreaterThan(0);
  expect(data.field.available).toBe(89856);
  expect(data.field.depletion).toBeNull();
  expect(data.field.demand).toBeUndefined();
  expect(JSON.stringify(data)).not.toContain(inbound.id);
  await advanceMining(new Date(now + 6 * minute));
  expect((await read()).players).toEqual([]);
  await request(app).get("/api/map/objects/rival/mining").expect(404);
});

it("collapses below five percent of usable ore, capped at 2500, excluding belts", () => {
  const small = { rarity: 1, initial: 20000, reserve: 2000 };
  const large = { rarity: 4, initial: 100000, reserve: 10000 };
  expect(nearlyEmpty(small, { ...empty(), titanium: 2900 })).toBe(false);
  expect(nearlyEmpty(small, { ...empty(), titanium: 2899 })).toBe(true);
  expect(nearlyEmpty(large, { ...empty(), titanium: 12500 })).toBe(false);
  expect(nearlyEmpty(large, { ...empty(), titanium: 12499 })).toBe(true);
  expect(nearlyEmpty({ ...large, rarity: 5 }, { ...empty(), titanium: 10001 })).toBe(false);
});

it("waits for the final miner, then collapses with finite debris for inbound fleets", async () => {
  await world(1240); // 1116 available, 36 left after 9 full holds
  const now = Date.now();
  const first = await send(user, 9, now);
  const late = await send("rival", 12, now + 6 * minute);
  await advanceMining(new Date(now + 5 * minute - 1000));
  expect((await get(first.id)).status).toBe("OPERATING");
  expect(await prisma.asteroid.count({ where: { depletedAt: null } })).toBe(1);
  await advanceMining(new Date(now + 5 * minute));
  expect(await amount(first.id)).toBe(1080);
  expect((await get(first.id)).status).toBe("RETURNING");
  expect((await get(late.id)).recovery).toBe(true);
  expect(await amount(late.id)).toBe(124);
  await advanceMining(new Date(now + 7 * minute));
  expect((await get(late.id)).status).toBe("RETURNING");
  expect(await amount(late.id)).toBe(124);
  expect(await prisma.asteroid.count({ where: { respawnAt: { not: null } } })).toBe(1);
});

it("rotates untouched fields after 30–60 minutes without waiting for a mining cooldown", async () => {
  await world();
  const now = Date.now();
  await initializeFieldTimers();
  const field = await prisma.asteroid.findUniqueOrThrow({ where: { id: "field" } });
  expect(+field.expiresAt!).toBeGreaterThanOrEqual(now + 30 * minute);
  expect(+field.expiresAt!).toBeLessThanOrEqual(Date.now() + 60 * minute);
  await advanceMining(field.expiresAt!);
  await maintainFields(field.expiresAt!);
  const replacement = await prisma.asteroid.findFirstOrThrow();
  expect(replacement.id).not.toBe("field");
  expect(replacement.expiresAt).not.toBeNull();
});

it("keeps a Legendary field with inbound miners and substantial leftovers", async () => {
  await world(100000);
  const now = Date.now();
  await prisma.asteroid.update({
    where: { id: "field" },
    data: { rarity: 4, expiresAt: new Date(now + 1) },
  });
  const rig = await send(user, 1, now + minute);
  await advanceMining(new Date(now + 5000));
  await advanceMining(new Date(now + 6 * minute));
  await initializeFieldTimers();
  await advanceMining(new Date(now + 70 * minute));
  expect(await amount(rig.id)).toBe(120);
  expect(await prisma.asteroid.count({ where: { rarity: 4, depletedAt: null } })).toBe(1);
});
