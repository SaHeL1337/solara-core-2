import { returnEmptyFleets } from "../jobs/returns";
import { jobService } from "../jobs/job.service";
import { simulateTemplate } from "../templates/templates.service";
import { finishBuildings, finishShips } from "../jobs/production";
import { expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { fleetService } from "../fleet/fleet.service";
import { playerState } from "../users/users.service";
import { buyLicense, licenses, price } from "./licenses";
import { automate, order } from "./orders";
import { launch } from "./operations";
import { queueShips } from "../ships/ships.service";
import { addToQueue, getBuildings } from "../buildings/buildings.service";
import { exchangeFlux } from "../trading/trading.service";

const userId = "test-user-buildings";
const post = (path: string, data: object) =>
  request(app)
    .post("/api/empire/" + path)
    .send(data);
async function setup(n = 2, planning = true) {
  await prisma.user.createMany({
    data: [{ id: userId, colonyLicenses: n, flux: 1000 }, { id: "SYSTEM" }],
  });
  if (planning) await prisma.researchedNode.create({ data: { userId, nodeId: "PLANNING" } });
  const worlds = Array.from({ length: n }, (_, i) => ({
    id: "p" + i,
    name: "Colony " + i,
    x: i,
    y: i + 2,
    type: "PLANET" as const,
    titanium: 100000,
    silicate: 100000,
    isotope: 100000,
  }));
  await prisma.spaceObject.createMany({ data: worlds });
  await prisma.planet.createMany({
    data: worlds.map(({ id }) => ({
      id,
      ownerId: userId,
      population: 500,
      populationCapacity: 1000,
      storageCapacity: 27000,
      planId: "test",
    })),
  });
  await prisma.planetBuilding.createMany({
    data: worlds.flatMap(({ id }) =>
      [
        "SHIPYARD",
        "TRADING_HUB",
        "SILICATE_MINE",
        "TITANIUM_MINE",
        "ISOTOPE_COLLECTOR",
        "HOUSING_BLOCK",
        "STORAGE",
        "GOVERNMENT_BUILDING",
        "SHIELD_GENERATOR",
        "PLANETARY_DEFENSE",
      ].map((type) => ({ planetId: id, type, level: 5 })),
    ),
  });
  await prisma.planetShip.createMany({
    data: worlds.flatMap(({ id }) => [
      { planetId: id, type: "FIGHTER", count: 10 },
      { planetId: id, type: "COLONY_SHIP", count: 1 },
    ]),
  });
  await prisma.planetTemplate.create({
    data: {
      id: "test",
      name: "Frontier",
      userId,
      buildings: Array(8).fill("TITANIUM_MINE"),
      ships: { FIGHTER: 20 },
    },
  });
  await prisma.spaceObject.create({
    data: {
      id: "goal",
      type: "PLANET",
      x: 11,
      y: 5,
      name: "Target",
      planet: { create: { ownerId: "SYSTEM" } },
    },
  });
}
it("charges a license once, serializes parallel invasions, and frees reservations", async () => {
  await setup();
  expect(price(2)).toBe(1);
  expect(price(1001)).toBeGreaterThan(price(1000));
  const send = (id: string) =>
    fleetService.dispatchFleet(userId, id, "goal", "CONQUER", { COLONY_SHIP: 1 });
  await expect(send("p0")).rejects.toThrow("license");
  const buys = await Promise.allSettled([buyLicense(userId, 3), buyLicense(userId, 3)]);
  expect(buys.filter((b) => b.status === "fulfilled")).toHaveLength(1);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).flux).toBe(990);
  const orders = await Promise.allSettled([send("p0"), send("p1")]);
  expect(orders.filter((b) => b.status === "fulfilled")).toHaveLength(1);
  expect(await licenses(userId)).toMatchObject({ total: 3, owned: 2, reserved: 1, free: 0 });
  await prisma.fleetMovement.updateMany({ data: { status: "RETURNING" } });
  expect((await licenses(userId)).free).toBe(1);
  await prisma.conquest.create({
    data: { initiatorId: userId, spaceObjectId: "goal", conquestPointsRequired: 100 },
  });
  expect((await licenses(userId)).free).toBe(0);
  await prisma.conquest.updateMany({ data: { isActive: false } });
  await prisma.planet.update({ where: { id: "p1" }, data: { ownerId: "SYSTEM" } });
  expect((await licenses(userId)).free).toBe(2);
});
it("respects targets, pending orders, fleets in flight, ownership, queue length and opt-in research", async () => {
  await setup();
  await prisma.planetTemplate.update({
    where: { id: "test" },
    data: { buildings: Array(10).fill("TITANIUM_MINE") },
  });
  const ids = ["p0", "p1"];
  await post("manage", { ids, kind: "automation", ships: true }).expect(400);
  await post("orders", { ids, kind: "fill", preview: true }).expect(200);
  await post("orders", { ids: [...ids, "goal"], kind: "next" }).expect(400);
  await post("orders", { ids, kind: "next", preview: true }).expect(200);
  expect(await prisma.buildingQueue.count()).toBe(0);
  await addToQueue(userId, "p0", "TITANIUM_MINE");
  await queueShips(userId, "p0", "FIGHTER", 3);
  await fleetService.dispatchFleet(userId, "p0", "goal", "ATTACK", { FIGHTER: 5 });
  await prisma.researchedNode.createMany({
    data: ["QUEUE_1", "QUEUE_2", "QUEUE_3", "PRODUCTION_1", "AUTO_BUILD", "AUTO_SHIPS", "REGIONAL"].map((nodeId) => ({ userId, nodeId })),
  });
  await post("manage", { ids, kind: "automation", build: true, ships: true }).expect(200);
  await automate();
  expect(await prisma.buildingQueue.count()).toBe(8);
  expect(await prisma.buildingQueue.count({ where: { status: "BUILDING" } })).toBe(2);
  expect((await prisma.shipQueue.aggregate({ _sum: { quantity: true } }))._sum.quantity).toBe(20);
  await post("orders", { ids, kind: "rebuild" }).expect(200);
  expect((await prisma.shipQueue.aggregate({ _sum: { quantity: true } }))._sum.quantity).toBe(20);
  expect(
    (
      await prisma.buildingQueue.findMany({ where: { planetId: "p0" }, orderBy: { position: "asc" } })
    ).map((b) => b.targetLevel),
  ).toEqual([6, 7, 8, 9]);
  await post("manage", { ids, kind: "automation" }).expect(200);
  expect(await prisma.planet.count({ where: { nextAutomation: { not: null } } })).toBe(0);
  const tag = await prisma.tag.create({ data: { userId, name: "Line" } });
  await post("manage", { kind: "tag", ids, tag: tag.id }).expect(200);
  expect((await request(app).get("/api/empire?tag=" + tag.id)).body.total).toBe(2);
});
it("uses independent travel and home housing with atomic coordinated orders", async () => {
  await setup();
  await prisma.spaceObject.update({ where: { id: "goal" }, data: { x: 12, y: 2 } });
  const cmd = {
    mission: "ATTACK" as const,
    owner: "SYSTEM",
    expectedSiege: null,
    targetId: "goal",
    sync: true,
    waves: ["p0", "p1"].map((originId) => ({ originId, ships: { FIGHTER: 6 } })),
  };
  await expect(launch(userId, cmd)).rejects.toThrow("Logistics");
  await prisma.researchedNode.create({ data: { userId, nodeId: "LOGISTICS" } });
  cmd.waves[1].ships.FIGHTER = 11;
  await expect(launch(userId, cmd)).rejects.toThrow("available");
  expect(await prisma.planetShip.count({ where: { count: 10 } })).toBe(2);
  cmd.waves[1].ships.FIGHTER = 6;
  await post("launch", cmd).expect(200);
  const fleets = await prisma.fleetMovement.findMany();
  expect(fleets).toHaveLength(2);
  expect(fleets[0].arrivalTime).toEqual(fleets[1].arrivalTime);
  expect(+fleets[0].arrivalTime - +fleets[0].startTime).toBe(8 * 60000);
  expect(await prisma.planet.count({ where: { population: 500 } })).toBe(2);
  expect(await prisma.planetShip.count({ where: { count: 4 } })).toBe(2);
  const { body } = await request(app).get("/api/fleet/movements?version=initial").expect(200);
  expect(body.data).toHaveLength(2);
  expect(
    (await request(app).get("/api/fleet/movements?version=" + body.version)).body.data,
  ).toBeUndefined();
  await prisma.fleetMovement.updateMany({
    data: { status: "RETURNING", returnArrivalTime: new Date() },
  });
  await prisma.planet.update({ where: { id: "p1" }, data: { ownerId: "SYSTEM" } });
  await returnEmptyFleets(new Date());
  await returnEmptyFleets(new Date());
  expect(await prisma.fleetMovement.count({ where: { status: "COMPLETED" } })).toBe(2);
  expect(
    (await prisma.planetShip.findMany({ where: { type: "FIGHTER" }, orderBy: { planetId: "asc" } })).map(
      (s) => s.count,
    ),
  ).toEqual([10, 4]);
});
it("resolves simultaneous waves in manifest order even across retries and two-digit wave counts", async () => {
  await setup(11);
  await prisma.researchedNode.create({ data: { userId, nodeId: "LOGISTICS" } });
  await prisma.spaceObject.update({
    where: { id: "goal" },
    data: { titanium: 1, silicate: 0, isotope: 0 },
  });
  const origins = Array.from({ length: 11 }, (_, i) => "p" + (10 - i));
  const cmd = {
    mission: "ATTACK" as const,
    owner: "SYSTEM",
    expectedSiege: null,
    targetId: "goal",
    sync: true,
    waves: origins.map((originId) => ({ originId, ships: { FIGHTER: 1 } })),
  };
  await expect(
    launch(userId, { ...cmd, waves: [{ originId: "p1", ships: { COLONY_SHIP: 1 } }] }),
  ).rejects.toThrow("warship");
  await launch(userId, cmd);
  const orders = await fleetService.getMovementsForUser(userId);
  expect(orders.map((f) => f.originId)).toEqual(origins);
  expect(new Set(orders.map((f) => +f.arrivalTime)).size).toBe(1);
  expect(new Set(orders.map((f) => +f.startTime)).size).toBe(1);
  expect(orders[9]).toMatchObject({ waveNumber: 10, waveCount: 11 });
  await prisma.fleetMovement.updateMany({
    data: { arrivalTime: new Date(Date.now() - 500), startTime: new Date(Date.now() - 600000) },
  });
  await jobService.processFleetMovements();
  await jobService.processFleetMovements();
  const hauls = await prisma.fleetResource.findMany();
  expect(hauls).toMatchObject([{ fleetMovementId: orders[0].id, type: "TITANIUM", amount: 1 }]);
  const inbox = await prisma.message.findMany({
    where: { recipientId: userId, category: "ATTACK" },
  });
  expect(inbox).toHaveLength(11);
  const campaigns = await prisma.chronicle.findMany({
    include: { steps: { orderBy: { position: "asc" } } },
  });
  expect(campaigns).toMatchObject([{ waves: 11, loot: 1 }]);
  expect(campaigns[0].steps.map(s => s.origin)).toEqual(origins);
  expect(campaigns[0].steps[9].detail).toMatchObject({ waveNumber: 10, waveCount: 11 });
  for (const row of inbox) {
    const report = JSON.parse(row.body);
    expect(report.origin.id).toBe(origins[report.waveNumber - 1]);
    expect(report.waveCount).toBe(11);
  }
});

it("keeps polling and page payloads bounded across 1000 colonies", async () => {
  await setup(1000);
  const now = Date.now();
  const state = await playerState(userId, "p987", "");
  const poll = await playerState(userId, "p987", state!.version);
  expect(poll?.active?.id).toBe("p987");
  expect(poll?.planets).toBeUndefined();
  expect(JSON.stringify(poll).length).toBeLessThan(16000);
  const a = Date.now();
  const page = await request(app).get("/api/empire?sort=name&page=12").expect(200);
  expect(page.body.total).toBe(1000);
  expect(page.body.rows).toHaveLength(40);
  expect(page.body.rows[0].name).toBe("Colony 480");
  const b = Date.now();
  const ids = state!.planets!.map((p) => p.id);
  await order(userId, ids, { kind: "next" });
  const c = Date.now();
  await exchangeFlux(
    userId,
    ids.map((planetId) => ({ planetId, fluxAmount: 1 })),
  );
  expect(await prisma.buildingQueue.count()).toBe(1000);
  const trade = Date.now() - c;
  await order(userId, ids, { kind: "rebuild" });
  const finish = Date.now();
  const future = new Date(Date.now() + 3600000);
  await finishBuildings(future);
  await finishShips(future);
  const worker = Date.now() - finish;
  expect(await prisma.planetShip.count({ where: { type: "FIGHTER", count: 20 } })).toBe(1000);
  expect(await prisma.planetBuilding.count({ where: { type: "TITANIUM_MINE", level: 6 } })).toBe(1000);
  const origins = await request(app).get("/api/empire?target=goal&selection=origins").expect(200);
  expect(origins.body).toHaveLength(1000);
  const started = Date.now();
  await launch(userId, {
    mission: "ATTACK",
    owner: "SYSTEM",
    expectedSiege: null,
    targetId: "goal",
    sync: false,
    waves: ids.map((originId) => ({ originId, ships: { FIGHTER: 3 } })),
  });
  const dispatch = Date.now() - started;
  expect(await prisma.planetShip.count({ where: { type: "FIGHTER", count: 17 } })).toBe(1000);
  await prisma.fleetMovement.updateMany({
    data: { status: "RETURNING", returnArrivalTime: new Date() },
  });
  const rt = Date.now();
  await returnEmptyFleets(new Date());
  const returns = Date.now() - rt;
  expect(await prisma.planetShip.count({ where: { type: "FIGHTER", count: 20 } })).toBe(1000);
  console.log("EMPIRE BENCH", {
    dispatch,
    returns,
    initialPlusPoll: a - now,
    bytes: Buffer.byteLength(JSON.stringify(poll)),
    page: b - a,
    queue: c - b,
    trade,
    worker,
  });
}, 30000);

it("starts the supplied plans on empty worlds and keeps a stable directory through housing changes", async () => {
  await setup();
  const initial = await playerState(userId, "p0", "");
  const presets = initial!.templates!.filter((t) => "isPredefined" in t);
  expect(presets.length).toBeGreaterThan(0);
  for (const t of presets) {
    expect(simulateTemplate(t.buildings as string[], t.ships as Record<string, number>).errors).toEqual(
      [],
    );
  }
  await prisma.planetBuilding.deleteMany({ where: { planetId: "p1" } });
  await prisma.planet.update({
    where: { id: "p1" },
    data: { planId: presets[0].id, population: 0, populationCapacity: 0 },
  });
  await order(userId, ["p1"], { kind: "next" });
  expect(await prisma.buildingQueue.findFirst()).toMatchObject({
    buildingType: "HOUSING_BLOCK",
    targetLevel: 1,
  });
  const poll = await playerState(userId, "p1", initial!.version);
  expect(poll?.planets).toBeUndefined();
  expect(poll?.templates).toBeUndefined();
  expect(poll?.active?.population).toBe(0);
});

it("caps rebuilds at the reviewed amount and rejects a superseded building order", async () => {
  await setup();
  await prisma.planet.update({ where: { id: "p0" }, data: { population: 3 } });
  const ids = ["p0"];
  const preview = async (kind: string) =>
    (await post("orders", { ids, kind, preview: true }).expect(200)).body.result[0];
  const unit = await preview("rebuild");
  expect(unit.ships.FIGHTER).toBeGreaterThan(0);
  expect(unit.ships.FIGHTER).toBeLessThan(10);
  await prisma.planet.update({ where: { id: "p0" }, data: { population: 500 } });
  await post("orders", { ids, kind: "rebuild", expected: { p0: unit } }).expect(200);
  expect((await prisma.shipQueue.findFirstOrThrow()).quantity).toBe(unit.ships.FIGHTER);
  const step = await preview("next");
  await addToQueue(userId, "p0", "TITANIUM_MINE");
  await post("orders", { ids, kind: "next", expected: { p0: step } }).expect(400);
  expect(await prisma.buildingQueue.count()).toBe(1);
});

it("completes repeated levels and consecutive ship batches once, respecting pauses", async () => {
  await setup();
  await prisma.researchedNode.createMany({
    data: ["QUEUE_1", "QUEUE_2"].map((nodeId) => ({ userId, nodeId })),
  });
  for (const type of ["HOUSING_BLOCK", "HOUSING_BLOCK", "STORAGE"]) await addToQueue(userId, "p0", type);
  await queueShips(userId, "p0", "FIGHTER", 2);
  await queueShips(userId, "p0", "FIGHTER", 3);
  await queueShips(userId, "p1", "FIGHTER", 2);
  await prisma.shipQueue.updateMany({ where: { planetId: "p1" }, data: { pausedAt: new Date() } });
  const future = new Date(Date.now() + 3600000);
  for (let i = 0; i < 2; i++) {
    await finishBuildings(future);
    await finishShips(future);
  }
  expect(await prisma.planet.findUnique({ where: { id: "p0" } })).toMatchObject({
    populationCapacity: 1600,
    storageCapacity: 33000,
  });
  expect(
    (await prisma.planetBuilding.findFirstOrThrow({ where: { planetId: "p0", type: "HOUSING_BLOCK" } }))
      .level,
  ).toBe(7);
  expect(
    (await prisma.planetShip.findMany({ where: { type: "FIGHTER" }, orderBy: { planetId: "asc" } })).map(
      (s) => s.count,
    ),
  ).toEqual([15, 10]);
});

it("reports completed steps, the blocked level and completion for automated colonies", async () => {
  await setup();
  await prisma.researchedNode.create({ data: { userId, nodeId: "AUTO_BUILD" } });
  await prisma.planet.updateMany({ where: { ownerId: userId }, data: { autoBuild: true } });
  await prisma.spaceObject.update({
    where: { id: "p0" },
    data: { titanium: 0, updatedAt: new Date(Date.now() + 60000) },
  });
  await prisma.planetBuilding.update({
    where: { planetId_type: { planetId: "p1", type: "TITANIUM_MINE" } },
    data: { level: 9 },
  });
  const { body } = await request(app).get("/api/empire").expect(200);
  expect(body.rows[0].autoConstruction).toMatchObject({
    done: 5,
    total: 8,
    next: "Titanium Mine 6",
    status: "Not enough titanium",
  });
  expect(body.rows[1].autoConstruction).toMatchObject({ done: 8, total: 8, status: "Plan complete" });
});

it("unlocks management and the directory together, leaving manual building and licenses available", async () => {
  await setup(2, false);
  const state = await playerState(userId, "p0", "");
  expect(state?.templates).toEqual([]);
  expect((await getBuildings(userId, "p0")).guidance).toBeUndefined();
  for (const path of ["empire", "templates", "templates/config", "tags"])
    await request(app).get("/api/" + path).expect(403);
  await request(app).post("/api/tags").send({ name: "Capital" }).expect(403);
  await post("manage", { ids: ["p0"], kind: "assign", plan: "predefined-basic-outpost" }).expect(403);
  await post("orders", { ids: ["p0"], kind: "fill" }).expect(403);
  await post("license", { slot: 3 }).expect(200);
  await addToQueue(userId, "p0", "TITANIUM_MINE");
  await prisma.researchedNode.create({ data: { userId, nodeId: "PLANNING" } });
  const unlocked = await playerState(userId, "p0", state!.version);
  expect(unlocked?.templates?.length).toBeGreaterThan(1);
  expect((await getBuildings(userId, "p0")).guidance).toMatchObject({
    next: "TITANIUM_MINE", autoBuild: false, assigned: "test",
  });
});

it("keeps suggestions in sync with tag priority, direct plans and pending builds", async () => {
  await setup();
  const ids = ["p0"];
  const tag = await prisma.tag.create({ data: { userId, name: "Mine" } });
  await prisma.planetTemplate.update({ where: { id: "test" }, data: { tagId: tag.id } });
  await post("manage", { ids, kind: "tag", tag: tag.id }).expect(200);
  await post("manage", { ids, kind: "assign", plan: null }).expect(200);
  const guide = async () => (await getBuildings(userId, "p0")).guidance;
  expect(await guide()).toMatchObject({ assigned: "test", direct: null, next: "TITANIUM_MINE" });
  const second = await prisma.tag.create({ data: { userId, name: "Export" } });
  await post("manage", { ids, kind: "tag", tag: second.id }).expect(200);
  await prisma.planetTemplate.create({
    data: { name: "Conflict", userId, tagId: second.id, buildings: [], ships: {} },
  });
  expect(await guide()).toMatchObject({ assigned: null, next: null });
  await prisma.planetBuilding.deleteMany({ where: { planetId: "p0" } });
  await post("manage", { ids, kind: "assign", plan: "predefined-industrial-core" }).expect(200);
  expect(await guide()).toMatchObject({ next: "TITANIUM_MINE", autoBuild: false });
  expect(await prisma.buildingQueue.count()).toBe(0);
  await post("orders", { ids, kind: "next" }).expect(200);
  expect(await guide()).toMatchObject({ next: "SILICATE_MINE" });
  await prisma.researchedNode.create({ data: { userId, nodeId: "QUEUE_1" } });
  expect((await post("orders", { ids, kind: "fill", preview: true })).body.result[0].queued)
    .toEqual(["Silicate Mine 1"]);
});
