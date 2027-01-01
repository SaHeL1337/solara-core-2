import { expect, it, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "../../lib/prisma";
import { admit, tick } from "./scheduler";
import { settings, roster, timetable } from "./rules";
import { observe } from "./observe";
import { plan } from "./planner";
import { completePlayerSetup, createUser } from "../users/users.service";
import { fleetService } from "../fleet/fleet.service";
import { launch } from "../empire/operations";
import { protectionUntil } from "../users/protection";
import { jobService } from "../jobs/job.service";
import { execute } from "./execute";
import { actionKey, type Memory } from "./rules";
import { change, contestStats } from "./admin";
import { policyFor } from "./scheduler";
import request from "supertest";
import app from "../../app";
import { settle } from "../mining/mining.service";
import { spawnRifts } from "../rifts/events";
import { capabilities } from "./planner";
import { Prisma } from "../../generated/prisma";
import gameConfig from "../../config/game.json";
import { mines } from "../../config/balance";
import { weights } from "../market/rules";
import { postOffer } from "../market/market";
import { supply } from "./economy";
import type { Choice } from "./rules";

beforeEach(() => {
  vi.stubEnv("SOLARA_BOTS", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
});
async function start() {
  await createUser("human");
  await completePlayerSetup("human", "Nova", "Commander");
  expect(await admit()).toBe(true);
  return prisma.botPilot.findFirstOrThrow();
}
it("registers once with ordinary inventories in shared systems and leaves neutral targets", async () => {
  expect(await admit()).toBe(false);
  await start();
  expect(await admit()).toBe(false);
  const users = await prisma.user.findMany({
    where: { id: { not: "SYSTEM" } },
    include: { planets: { include: { spaceObject: true, ships: true, buildings: true } } },
  });
  expect(users.length).toBe(roster.length + 1);
  const player = users.find((u) => !u.isNpc)!;
  for (const u of users) {
    expect(u.flux).toBe(player.flux);
    expect(u.planets).toHaveLength(1);
    const p = u.planets[0];
    expect(p.ships).toHaveLength(0);
    expect(p.buildings).toHaveLength(0);
    const { x, y, titanium, silicate, isotope } = p.spaceObject;
    expect(player.planets[0].spaceObject).toMatchObject({ titanium, silicate, isotope });
    const distances = users
      .filter((a) => a !== u)
      .map((a) => Math.hypot(x - a.planets[0].spaceObject.x, y - a.planets[0].spaceObject.y));
    expect(Math.min(...distances)).toBeGreaterThanOrEqual(8);
    expect(Math.min(...distances)).toBeLessThanOrEqual(65);
  }
  const systems = await prisma.solarSystem.findMany({
    include: { members:{include:{planet:{include:{ships:true,buildings:true}}}} }
  });
  expect(systems.length).toBeLessThanOrEqual(7);
  for (const {members} of systems) {
    const neutral = members.filter(m=>m.planet?.ownerId==="SYSTEM");
    const owned = members.filter(m=>m.planet&&m.planet.ownerId!=="SYSTEM");
    expect(owned.length).toBeLessThanOrEqual(3);
    expect(neutral.length).toBeGreaterThanOrEqual(2);
    expect(neutral.some(m=>!m.planet!.ships.length&&!m.planet!.buildings.some(b=>b.type==="PLANETARY_DEFENSE"))).toBe(true);
  }
}, 15000);
it("persists a delayed decision and executes the real mine order just once under concurrent workers", async () => {
  const b = await start();
  const view = await observe(b, settings([], Date.now()), Date.now());
  expect(view?.faults).toEqual([]);
  const d = plan(view!, "same", "0");
  expect(plan(view!, "same", "0")).toEqual(d);
  expect(d.picked?.action.kind).toBe("upgrade");
  expect(d.evidence.slots).toBe(1);
  await prisma.botPilot.updateMany({ data: { due: null } });
  const step = async () => {
    await prisma.botPilot.update({ where: { id: b.id }, data: { due: new Date() } });
    await Promise.all([tick(), tick()]);
    return prisma.botPilot.findUniqueOrThrow({ where: { id: b.id } });
  };
  expect((await step()).until).toBeTruthy();
  const pending = await step();
  expect(pending.pending).toBeTruthy();
  expect(await prisma.buildingQueue.count()).toBe(0);
  await step();
  expect(await prisma.botEntry.findFirst({ where: { kind: "Blocked" } })).toBeNull();
  expect(await prisma.buildingQueue.count()).toBe(1);
  expect(await prisma.botEntry.count({ where: { kind: "Build" } })).toBe(1);
  const admin = "test-user-buildings";
  gameConfig.gameAdmins.push(admin);
  try {
    const path = "/api/admin/bots";
    const { body } = await request(app).get(path).expect(200);
    expect(body.pilots.length).toBe(roster.length);
    const entry = body.journal.find((e: { kind: string }) => e.kind === "Build");
    const rescore = await request(app)
      .post(path + "/preview")
      .send({ id: entry.id, scope: b.id, value: { disabled: ["Build"] } })
      .expect(200);
    expect(rescore.body.every((r: { reason: string }) => r.reason !== entry.message)).toBe(true);
    expect(await prisma.botChange.count()).toBe(0);
    expect(await prisma.buildingQueue.count()).toBe(1);
    const field = entry.details.evidence.fields[0];
    const inspection = await request(app).get(path).query({ subject: field.id }).expect(200);
    expect(inspection.body.journal.length).toBeGreaterThan(0);
  } finally {
    gameConfig.gameAdmins.pop();
  }
  await step();
  await prisma.botSetting.create({ data: { scope: "global", value: { pause: true } } });
  expect((await step()).until).toBeNull();
  expect(await prisma.researchQueue.count()).toBe(0);
}, 15000);
it("enforces starter protection and only forfeits it on a committed offensive launch", async () => {
  const bot = await start();
  const home = await prisma.planet.findFirstOrThrow({ where: { ownerId: "human" } });
  const enemy = await prisma.planet.findFirstOrThrow({ where: { ownerId: bot.id } });
  const u = await prisma.user.findUniqueOrThrow({ where: { id: "human" } });
  await prisma.planetShip.createMany({
    data: [
      { planetId: home.id, type: "FIGHTER", count: 2 },
      { planetId: enemy.id, type: "SCANNER", count: 5 },
    ],
  });
  const scan = () => fleetService.dispatchFleet(bot.id, enemy.id, home.id, "SCAN", { SCANNER: 3 });
  await expect(scan()).rejects.toThrow("Protected");
  await expect(fleetService.dispatchFleet("human", home.id, enemy.id, "ATTACK", { FIGHTER: 1 })).rejects.toThrow("Protected");
  await prisma.user.update({where:{id:bot.id},data:{riftJoinedAt:new Date(0)}});
  await expect(
    fleetService.dispatchFleet("human", home.id, enemy.id, "ATTACK", { FIGHTER: 3 }),
  ).rejects.toThrow();
  expect(await protectionUntil(u.id)).toBeTruthy();
  await launch("human", {
    mission: "ATTACK",
    targetId: enemy.id,
    owner: bot.id,
    expectedSiege: null,
    sync: false,
    waves: [{ originId: home.id, ships: { FIGHTER: 1 } }],
  });
  expect(await protectionUntil(u.id)).toBeNull();
  await scan();
  expect(await prisma.fleetMovement.count()).toBe(2);
}, 15000);
it("budgets visits around an unbroken night", () => {
  for (const [id, r] of roster) {
    const day = timetable(id, r, Date.now());
    expect(day.end - day.start).toBe(17 * 3600000);
    expect(day.visits.every((t) => t >= day.start && t <= day.end)).toBe(true);
  }
});

it("can bootstrap miners, research and fly without gifted stock, ships or completed buildings", async () => {
  await start();
  const b = await prisma.botPilot.findFirstOrThrow({
    where: { style: "Miner", routine: "Regular" },
  });
  const decisions: string[] = [];
  const recent: NonNullable<Memory["recent"]> = [];
  const startAt = Date.now();
  // Only the isolated scenario advances a test clock. Run the normal game
  // jobs and commands on each step. No edits to inventories or job queues.
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    for (let i = 0; i < 35; i++) {
      const now = startAt + i * 18000;
      vi.setSystemTime(now);
      await jobService.processCompletedBuildings();
      await jobService.processCompletedResearch();
      await jobService.processCompletedShips();
      const view = await observe({ ...b, turn: i, memory: { recent } }, settings([], now), now);
      const d = plan(view!, "scenario" + i, "0");
      if (!d.picked) continue;
      const { activity, action, reason } = d.picked;
      await prisma.$transaction((tx) => execute(tx, b.id, d.planetId, action));
      recent.push({ key: actionKey(action), at: now });
      decisions.push(activity + " " + reason);
      if (activity === "Mining" && decisions.some((q) => q.startsWith("Research"))) break;
    }
    expect(decisions.join("\n")).toContain("Mining ");
    expect(
      await prisma.fleetMovement.count({ where: { missionType: "MINE", userId: b.id } }),
    ).toBeGreaterThan(0);
    expect(decisions.join("\n")).toContain("Research ");
  } finally {
    vi.useRealTimers();
  }
}, 30000);

it("limits tuning and rollback to the intended group and versions", async () => {
  const b = await start();
  const input = {
    scope: b.routine,
    version: 0,
    reason: "Test a more cautious reserve",
    value: { reserve: 55 },
  };
  await change("operator", input);
  await expect(change("operator", input)).rejects.toThrow("Refresh");
  const rows = await prisma.botSetting.findMany();
  expect(policyFor(b, rows, Date.now()).policy.reserve).toBe(55);
  expect(policyFor({ ...b, routine: "Other" }, rows, Date.now()).policy.reserve).toBe(25);
  await expect(change("operator", { ...input, version: 1, value: { reserve: 0 } })).rejects.toThrow(
    "Invalid",
  );
  const previous = await prisma.botChange.findFirstOrThrow();
  await change("operator", { ...input, version: 1, undo: previous.id });
  expect(policyFor(b, await prisma.botSetting.findMany(), Date.now()).policy.reserve).toBe(25);
  expect(await prisma.botChange.count()).toBe(2);
}, 15000);

it("keeps live diagnostics and all tuning behind the admin guard", async () => {
  await request(app).get("/api/admin/bots").expect(403);
  await request(app)
    .post("/api/admin/bots")
    .send({ scope: "global", value: { pause: true } })
    .expect(403);
  await request(app).post("/api/admin/bots/preview").send({}).expect(403);
  expect(await prisma.botChange.count()).toBe(0);
});

it("allows competing commanders to commit to the same deposit and extract from a single stock", async () => {
  await start();
  const bots = await prisma.botPilot.findMany({ take: 2 });
  const users = await prisma.planet.findMany({
    where: { ownerId: { in: bots.map((b) => b.id) } },
    include: { spaceObject: true },
  });
  const [a, b] = users.map((p) => p.spaceObject);
  const x = Math.floor((a.x + b.x) / 2),
    y = Math.floor((a.y + b.y) / 2);
  await prisma.spaceObject.create({
    data: {
      id: "shared",
      type: "ASTEROID",
      x,
      y,
      name: "Shared",
      titanium: 3000,
      silicate: 3000,
      isotope: 3000,
      asteroid: { create: { composition: "Mixed", rarity: 1, initial: 9000, reserve: 900 } },
    },
  });
  for (const pilot of bots) {
    const world = users.find((p) => p.ownerId === pilot.id)!;
    await prisma.planetShip.create({ data: { planetId: world.id, type: "MINER", count: 5 } });
    const v = await observe(pilot, settings([{ range: 95 }], Date.now()), Date.now());
    const choice = plan(v!, "test", "1").choices.find((c) => c.subject === "shared");
    expect(choice?.activity).toBe("Mining");
    await prisma.$transaction((tx) => execute(tx, pilot.id, world.id, choice!.action));
  }
  const flights = await prisma.fleetMovement.findMany({ where: { targetId: "shared" } });
  const arrival = Math.max(...flights.map((f) => +f.arrivalTime));
  await prisma.$transaction((tx) => settle(tx, "shared", new Date(arrival + 60000)));
  const loads = await prisma.fleetMovement.findMany({
    where: { targetId: "shared" },
    include: { resources: true },
  });
  const rock = await prisma.spaceObject.findUniqueOrThrow({ where: { id: "shared" } });
  const amounts = loads.map((f) => f.resources.reduce((n, r) => n + r.amount, 0));
  expect(Math.min(...amounts)).toBeGreaterThan(0);
  expect(loads.every((f) => f.miningContested)).toBe(true);
  expect(await contestStats()).toEqual([]);
  expect(rock.titanium + rock.silicate + rock.isotope + amounts[0] + amounts[1]).toBe(9000);
}, 15000);

it("uses only personal reconnaissance, requires a fresh report after retaliation and refuses changed ownership", async () => {
  const b = await start();
  const p = await prisma.planet.findFirstOrThrow({ where: { ownerId: b.id } });
  const other = await prisma.planet.findFirstOrThrow({ where: { ownerId: "human" } });
  await prisma.planetShip.createMany({
    data: [
      { planetId: p.id, type: "FIGHTER", count: 45 },
      { planetId: p.id, type: "SCANNER", count: 9 },
      { planetId: p.id, type: "COLONY_SHIP", count: 1 },
    ],
  });
  await prisma.user.update({ where: { id: b.id }, data: { colonyLicenses: 2 } });
  const now = Date.now();
  async function read() {
    const view = await observe(b, settings([{ range: 95 }], now), now);
    return { ...view!, style: "Raider" };
  }
  const v = await read();
  const w = v.worlds.find(
    (w) => w.owner === "SYSTEM" && Math.hypot(w.x - v.p.x, w.y - v.p.y) < 22,
  )!;
  expect(w.report).toBeUndefined();
  expect(w).not.toHaveProperty("titanium");
  expect(
    plan(v, "s", "1")
      .choices.filter((c) => c.subject === w.id)
      .map((c) => c.activity),
  ).toEqual(["Scan"]);
  const at = new Date(now - 60000).toISOString();
  const data = {
    ownerId: "SYSTEM",
    shipsOnPlanet: [],
    resources: { titanium: 500, silicate: 200, isotope: 100 },
    times: { shipsOnPlanet: at, resources: at },
  };
  await prisma.scanReport.create({ data: { userId: "human", planetId: w.id, data } });
  expect((await read()).worlds.find((x) => x.id === w.id)?.report).toBeUndefined();
  await prisma.scanReport.create({ data: { userId: b.id, planetId: w.id, data } });
  const observed = await read();
  const choices = plan(observed, "s", "1").choices.filter((c) => c.subject === w.id);
  expect(choices.map((c) => c.activity)).toContain("Raid");
  const settle = choices.find((c) => c.activity === "Expand")!;
  expect(settle.action).toMatchObject({ kind: "fleet", ships: { COLONY_SHIP: 1 } });
  if (settle.action.kind === "fleet") expect(settle.action.ships).toEqual({ COLONY_SHIP: 1 });
  // Neither live defenses nor stale away reports may slip into the bot's estimate.
  const updatedReport = async (awayAt: string) => {
    await prisma.scanReport.update({
      where: { userId_planetId: { userId: b.id, planetId: w.id } },
      data: { data: {
        ...data,
        buildings: [{ type: "PLANETARY_DEFENSE", level: 2 }, { type: "SHIELD_GENERATOR", level: 4 }],
        shipsAway: [{ returnAt: new Date(now + 1000).toISOString(), ships: [{ type: "BULWARK", count: 100 }] }],
        times: { ...data.times, buildings: at, shipsAway: awayAt },
      } },
    });
    return read();
  };
  const deep = await updatedReport(at);
  expect(deep.worlds.find((x) => x.id === w.id)?.report).toMatchObject({ defense: 2, shield: 4 });
  expect(plan(deep, "s", "1").choices.some((c) => c.subject === w.id)).toBe(false);
  const dated = await updatedReport(new Date(now - 3600000).toISOString());
  expect(dated.worlds.find((x) => x.id === w.id)?.report?.returning).toEqual([]);
  expect(plan(dated, "s", "1").choices.some((c) => c.subject === w.id && c.activity === "Raid")).toBe(true);
  const loss = { x: w.x, y: w.y, at: now, won: false, attacking: true };
  expect(
    plan({ ...observed, battles: [loss] }, "s", "1").choices.some((c) => c.subject === w.id),
  ).toBe(false);
  await prisma.planet.update({ where: { id: w.id }, data: { ownerId: other.ownerId } });
  await expect(prisma.$transaction((tx) => execute(tx, b.id, p.id, settle.action))).rejects.toThrow(
    "Ownership changed",
  );
  expect(await prisma.fleetMovement.count()).toBe(0);
  const updated = await read();
  const protectedWorld = updated.worlds.find((x) => x.id === w.id);
  expect(protectedWorld?.report).toBeUndefined();
  expect(protectedWorld?.protected).toBe(true);
  expect(plan(updated, "s", "1").choices.some((c) => c.subject === w.id)).toBe(false);
}, 15000);

it("buys a fair shortage once, enforces cooldowns and keeps playing if an optional capability fails", async () => {
  const b = await start();
  const p = await prisma.planet.findFirstOrThrow({ where: { ownerId: b.id } });
  const other = await prisma.planet.findFirstOrThrow({ where: { ownerId: "human" } });
  await prisma.planetBuilding.createMany({
    data: [
      ...mines.map((type) => ({ planetId: p.id, type, level: 2 })),
      ...[p.id, other.id].map((planetId) => ({ planetId, type: "TRADING_HUB", level: 1 })),
    ],
  });
  await prisma.spaceObject.update({ where: { id: p.id }, data: { isotope: 0, titanium: 4100 } });
  const offer = await postOffer("human", {
    give: "isotope",
    want: "titanium",
    giveAmount: 200,
    wantAmount: Math.floor((200 * weights.isotope) / weights.titanium),
    planetId: other.id,
    maxSeconds: 86400,
    requestId: "supply",
  });
  const v = await observe(b, settings([], Date.now()), Date.now());
  const proposals: Choice[] = [];
  supply(v!, proposals, []);
  const buy = proposals.find((c) => c.subject === offer.id)!;
  expect(buy?.action.kind).toBe("accept");
  const cooldown: Choice[] = [];
  supply({ ...v!, memory: { recent: [{ key: "purchase", at: Date.now() }] } }, cooldown, []);
  expect(cooldown.some((c) => c.subject === offer.id)).toBe(false);
  await prisma.$transaction((tx) => execute(tx, b.id, p.id, buy.action));
  expect((await prisma.marketOffer.findUniqueOrThrow({ where: { id: offer.id } })).phase).toBe(
    "TRANSIT",
  );
  capabilities.experimental = () => {
    throw Error("Unavailable");
  };
  try {
    const result = plan(v!, "replay", "1");
    expect(result.notes).toContain("experimental temporarily unavailable");
    expect(result.choices.some((c) => c.activity === "Build")).toBe(true);
  } finally {
    delete capabilities.experimental;
  }
}, 15000);

it("cooperates on a public rift and keeps accepted orders while retired pilots stay retired", async () => {
  await start();
  const b = await prisma.botPilot.findFirstOrThrow({
    where: { style: "Miner", routine: "Regular" },
  });
  const p = await prisma.planet.findFirstOrThrow({ where: { ownerId: b.id } });
  await prisma.planetShip.create({ data: { planetId: p.id, type: "FIGHTER", count: 24 } });
  await spawnRifts(new Date());
  await prisma.wormhole.updateMany({data:{startTier:1,threatLevel:1,signature:0}});
  const v = await observe(b, settings([{ range: 95 }], Date.now()), Date.now());
  const c = plan(v!, "s", "1").choices.find((c) => c.activity === "Rift");
  expect(c?.action.kind).toBe("fleet");
  await prisma.$transaction((tx) => execute(tx, b.id, p.id, c!.action));
  await prisma.botPilot.update({
    where: { id: b.id },
    data: { due: null, pending: Prisma.DbNull },
  });
  expect(await admit()).toBe(false);
  expect((await prisma.botPilot.findUniqueOrThrow({ where: { id: b.id } })).due).toBeNull();
  expect(await prisma.fleetMovement.count({ where: { userId: b.id, missionType: "HOLD" } })).toBe(
    1,
  );
}, 15000);
