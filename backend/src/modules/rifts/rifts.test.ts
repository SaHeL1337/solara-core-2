import { protectionMs } from "../users/protection";
import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { fleetService } from "../fleet/fleet.service";
import { jobService } from "../jobs/job.service";
import { advanceRifts, spawnRifts, withdraw } from "./events";
import { overview } from "./overview";
import { hour, minute, life, prizes } from "./rules";

import { simulate, profile, tierForRoll } from "./operation";
import { planOrder } from "./planner";

const now = new Date("2026-01-10T00:00:00Z");
const at = (hours: number) => new Date(+now + hour * hours);
async function player(id: string, x: number, rookie = false) {
  await prisma.user.create({
    data: {
      id,
      displayName: id,
      isSetupComplete: true,
      riftJoinedAt: rookie ? now : new Date(+now - protectionMs),
      flux: 0,
    },
  });
  await prisma.spaceObject.create({
    data: {
      id,
      x,
      y: 0,
      name: id,
      type: "PLANET",
      titanium: 1000,
      silicate: 1000,
      isotope: 1000,
      planet: {
        create: {
          ownerId: id,
          ships: {
            create: [
              { type: "FIGHTER", count: 10 },
              { type: "MINER", count: 20 },
            ],
          },
        },
      },
    },
  });
}
async function open() {
  await prisma.spaceObject.create({
    data: {
      id: "rift",
      x: 0,
      y: 0,
      name: "Test Rift",
      type: "WORMHOLE",
      wormhole: { create: { openedAt: now, lastTickAt: now } },
    },
  });
}
async function join(userId: string, count: number, arrivalTime = now) {
  await prisma.fleetMovement.create({
    data: {
      originId: userId,
      userId,
      targetId: "rift",
      missionType: "HOLD",
      status: "HOLDING",
      startTime: new Date(+arrivalTime - 10000),
      arrivalTime,
      ships: { create: { type: "FIGHTER", count } },
    },
  });
}
it("pays a smaller ally and credits only time served, with no last-second equal share", () => {
  const fleets = [
    ["ace", 1000, 0],
    ["rookie", 3, 0],
    ["late", 1, 9],
  ].map(([id, count, start]) => ({
    id: String(id),
    userId: String(id),
    arrivalTime: new Date(+now + Number(start) * minute),
    ships: [{ type: "FIGHTER", count: Number(count) }],
  }));
  const rift = {
    openedAt: now,
    lastTickAt: now,
    signature: -1,
    seal: 0,
    startTier: 1,
    garrison: {},
  };
  const result = simulate({ rift, fleets, entries: [] }, +at(1));
  expect(result.closed).toBeCloseTo(+now + 10 * minute);
  expect(result.entries.find((e) => e.userId === "late")?.minutes).toBeCloseTo(1);
  const split = prizes(result.entries, 200, true);
  expect(split.reduce((n, e) => n + e.reward, 0)).toBe(200);
  expect(split.find((e) => e.userId === "rookie")?.reward).toBeGreaterThanOrEqual(20);
  expect(split.find((e) => e.userId === "late")?.reward).toBe(0);
  expect(simulate({ rift, entries: [], fleets: [fleets[1]] }).closed).toBeCloseTo(
    +now + 100 * minute,
  );
});
it("closes and pays once across concurrent ticks and recalls inbound fleets", async () => {
  await open();
  await player("rookie", 2, true);
  await player("ally", 5);
  await join("rookie", 3);
  await join("ally", 27);
  await prisma.fleetMovement.create({
    data: {
      userId: "ally",
      originId: "ally",
      targetId: "rift",
      missionType: "HOLD",
      status: "EN_ROUTE",
      startTime: now,
      arrivalTime: at(2),
    },
  });
  await Promise.all([advanceRifts(at(1)), advanceRifts(at(1))]);
  expect(await prisma.fleetMovement.count({ where: { status: "RETURNING" } })).toBe(3);
  expect((await prisma.user.aggregate({ _sum: { flux: true } }))._sum.flux).toBe(25);
  expect(await prisma.chronicle.findMany()).toMatchObject([
    {
      kind: "rift",
      tier: 1,
      contributors: [{ share: expect.any(Number) }, { share: expect.any(Number) }],
    },
  ]);
  expect((await overview("rookie")).profile).toMatchObject({ closures: 1, assists: 1, highest: 1 });
  expect(await prisma.message.count()).toBe(2);
  const inbox = await prisma.message.findFirstOrThrow({ where: { recipientId: "rookie" } });
  expect(JSON.parse(inbox.body)).toMatchObject({
    type: "WORMHOLE_REPORT",
    wormholeId: "rift",
    ended: true,
    target: { x: 0, y: 0 },
    reward: (await prisma.user.findUniqueOrThrow({ where: { id: "rookie" } })).flux,
  });
});
it("protects new players, caps raid damage, rotates defenders and does not replay a missed wave", async () => {
  await open();
  await player("rookie", 2, true);
  await player("a", 8);
  await player("b", 10);
  await advanceRifts(at(12));
  expect(await prisma.riftRaid.count()).toBe(0);
  await advanceRifts(at(24));
  const raid = await prisma.riftRaid.findFirstOrThrow();
  const warning = await prisma.message.findFirstOrThrow({
    where: { recipientId: raid.ownerId, title: { startsWith: "Incoming raid" } },
  });
  expect(JSON.parse(warning.body)).toMatchObject({
    arrivesAt: raid.arrivesAt.toISOString(),
    origin: { name: "Test Rift", x: 0, y: 0 },
    target: { id: raid.targetId },
  });
  expect(warning.tags).toContain("defense");
  expect(raid.ownerId).not.toBe("rookie");
  expect(+raid.arrivesAt - +raid.launchedAt).toBeGreaterThanOrEqual(30 * minute);
  await advanceRifts(at(25));
  const p = await prisma.spaceObject.findUniqueOrThrow({ where: { id: raid.targetId } });
  expect(p.titanium).toBeGreaterThanOrEqual(900);
  expect(p.titanium).toBeLessThan(1000);
  await advanceRifts(at(50));
  const next = await prisma.riftRaid.findFirstOrThrow({ where: { result: null } });
  expect(next.ownerId).not.toBe(raid.ownerId);
  expect(await prisma.riftRaid.count()).toBe(2);
  await prisma.planetBuilding.create({
    data: { planetId: next.targetId, type: "PLANETARY_DEFENSE", level: 35 },
  });
  await advanceRifts(at(52));
  expect((await overview(next.ownerId)).profile.defenses).toBe(1);
  const reports = await prisma.message.findMany({ where: { tags: { has: "combat" } } });
  expect(reports).toHaveLength(2);
  for (const m of reports) {
    const wins = m.recipientId === next.ownerId;
    expect(m.tags).toEqual(
      expect.arrayContaining(["wormhole", "defense", wins ? "victory" : "defeat"]),
    );
    expect(JSON.parse(m.body)).toMatchObject({
      outcome: wins ? "REPELLED" : "RAIDED",
      target: { id: m.recipientId },
      origin: { id: "rift" },
      defenderShipsBefore: expect.any(Array),
      defenderShipsAfter: expect.any(Object),
      totalDefenderDefense: expect.any(Number),
    });
    if (!wins) expect(JSON.parse(m.body).lost.titanium).toBeGreaterThan(0);
  }
});
it("cancels a wave if the operation beats its arrival", async () => {
  await open();
  await player("pilot", 8);
  await advanceRifts(at(24));
  await join("pilot", 600, at(24));
  await advanceRifts(at(25));
  expect((await prisma.riftRaid.findFirstOrThrow()).result).toBe("CANCELLED");
  expect((await prisma.user.findFirstOrThrow()).flux).toBe(200);
});
it("closes the loop for a threatened commander and an inbound fleet without a contribution", async () => {
  await open();
  await player("defender", 8);
  await advanceRifts(at(24));
  await player("helper", 9);
  await player("late", 10);
  await join("helper", 600, at(24));
  await prisma.fleetMovement.create({
    data: {
      userId: "late",
      originId: "late",
      targetId: "rift",
      missionType: "HOLD",
      status: "EN_ROUTE",
      startTime: at(24),
      arrivalTime: at(26),
    },
  });
  await advanceRifts(at(25));
  await advanceRifts(at(26));
  const reports = (await prisma.message.findMany()).filter((m) => JSON.parse(m.body).ended);
  expect(reports.map((m) => m.recipientId).sort()).toEqual(["defender", "helper", "late"]);
  expect(JSON.parse(reports.find((m) => m.recipientId === "defender")!.body)).toMatchObject({
    outcome: "CANCELLED",
    target: { id: "defender" },
  });
});
it("spawns one regional opening, expires peacefully and respects the regional cooldown", async () => {
  await player("pilot", 2);
  await player("friend", 3);
  await spawnRifts(now);
  await spawnRifts(now);
  expect(await prisma.wormhole.count()).toBe(1);
  await advanceRifts(new Date(+now + life));
  await spawnRifts(at(97));
  expect(await prisma.wormhole.count({ where: { isClosed: false } })).toBe(0);
  await spawnRifts(at(145));
  expect(await prisma.wormhole.count({ where: { isClosed: false } })).toBe(1);
});
it("rejects utility and attack missions and lets a player recall a stationed fleet", async () => {
  await open();
  await player("pilot", 5);
  await prisma.wormhole.update({
    where: { id: "rift" },
    data: { openedAt: new Date(), lastTickAt: new Date() },
  });
  for (const action of ["ATTACK", "CONQUER", "MINE"] as const)
    await expect(
      fleetService.dispatchFleet("pilot", "pilot", "rift", action, { FIGHTER: 1 }),
    ).rejects.toThrow();
  await expect(
    fleetService.dispatchFleet("pilot", "pilot", "rift", "HOLD", { MINER: 1 }),
  ).rejects.toThrow();
  const fleet = await fleetService.dispatchFleet("pilot", "pilot", "rift", "HOLD", { FIGHTER: 3 });
  await prisma.fleetMovement.update({
    where: { id: fleet.id },
    data: { arrivalTime: new Date(Date.now() - 1000) },
  });
  await jobService.processFleetMovements();
  expect((await prisma.fleetMovement.findFirstOrThrow()).status).toBe("HOLDING");
  await withdraw("rift", "pilot");
  expect((await prisma.fleetMovement.findFirstOrThrow()).status).toBe("RETURNING");
});
it("keeps a protected participant safe and returns a fleet on natural expiry without paying", async () => {
  await open();
  await player("cadet", 5, true);
  await join("cadet", 1, at(24));
  await advanceRifts(at(24.5));
  expect(await prisma.riftRaid.count()).toBe(0);
  expect((await overview("cadet")).data[0].progress).toBeGreaterThan(0);
  await advanceRifts(at(96));
  expect((await prisma.user.findFirstOrThrow()).flux).toBe(0);
  expect((await prisma.fleetMovement.findFirstOrThrow()).status).toBe("RETURNING");
  expect(await prisma.riftRaid.count()).toBe(0);
});
it("credits the daily Flux total on closure and rejects a recall by a spectator", async () => {
  await open();
  await player("pilot", 8);
  await player("spectator", 6);
  await join("pilot", 30);
  expect(await withdraw("rift", "spectator")).toBe(false);
  await advanceRifts(at(1));
  const { statisticsService } = await import("../statistics/statistics.service");
  const report = await statisticsService.getDailyStatistics("pilot", at(2));
  expect(report.days[29].flux).toMatchObject({ total: 25, rifts: 25, exchanges: 0 });
});

it("honors the same 48-hour cutoff for raid selection and rechecks protection at impact", async () => {
  await open();
  await player("rookie", 4, true);
  await advanceRifts(at(24));
  expect(await prisma.riftRaid.count()).toBe(0);
  await advanceRifts(at(48));
  const raid = await prisma.riftRaid.findFirstOrThrow();
  expect(raid.ownerId).toBe("rookie");
  await prisma.user.update({ where: { id: "rookie" }, data: { riftJoinedAt: at(48) } });
  await advanceRifts(at(49));
  expect((await prisma.riftRaid.findUniqueOrThrow({ where: { id: raid.id } })).result).toBe(
    "CANCELLED",
  );
});
it("includes commanders who surrendered their protection in the next wave", async () => {
  await open();
  await player("rookie", 4, true);
  await prisma.provocation.create({ data: { id: "rookie", at: at(10) } });
  await advanceRifts(at(24));
  expect((await prisma.riftRaid.findFirstOrThrow()).ownerId).toBe("rookie");
  await advanceRifts(at(25));
  expect((await prisma.riftRaid.findFirstOrThrow()).result).toBe("RAIDED");
});

it("stops at a breach, releases crew once and pays after a fresh assault", async () => {
  await open();
  await player("a", 1);
  await player("b", 2);
  await prisma.planet.update({
    where: { id: "a" },
    data: { population: 10, populationCapacity: 100 },
  });
  await join("a", 3);
  await Promise.all([advanceRifts(at(1)), advanceRifts(at(1))]);
  const r = await prisma.wormhole.findFirstOrThrow();
  expect(r.seal).toBeCloseTo(0.5);
  expect(r.garrison).toEqual({ FIGHTER: 1 });
  expect(r.battles).toHaveLength(1);
  expect((await prisma.planet.findUniqueOrThrow({ where: { id: "a" } })).population).toBe(13);
  expect((await prisma.fleetMovement.findFirstOrThrow()).status).toBe("COMPLETED");
  await advanceRifts(at(2));
  expect((await prisma.wormhole.findFirstOrThrow()).seal).toBeCloseTo(0.5);
  await join("b", 8, at(2));
  await advanceRifts(at(3));
  const result = await prisma.wormhole.findFirstOrThrow();
  expect(result.isClosed).toBe(true);
  expect(result.battles).toMatchObject([
    { won: false, assault: false },
    { won: true, assault: true },
  ]);
  const rows = await prisma.riftContribution.findMany({ orderBy: { userId: "asc" } });
  expect(rows[0].combat).toBe(0);
  expect(rows[1].combat).toBeGreaterThan(0);
  expect(rows[0].reward + rows[1].reward).toBe(25);
  expect(rows[1].reward).toBeGreaterThan(rows[0].reward);
});

it("forecasts real survivors, shared defense, and conserved combat rewards", async () => {
  await open();
  await player("a", 1);
  await player("b", 2);
  await join("a", 6);
  await join("b", 2);
  const escort = await prisma.fleetMovement.findFirstOrThrow({ where: { userId: "b" } });
  await prisma.fleetShip.updateMany({
    where: { fleetMovementId: escort.id },
    data: { type: "BULWARK" },
  });
  const before = (await overview("b")).data[0];
  expect(before.next).toMatchObject({ won: true, left: { FIGHTER: 6, BULWARK: 2 } });
  expect(before.closesAt).toEqual(new Date(+now + 40 * minute));
  await advanceRifts(at(0.34));
  await advanceRifts(at(1));
  const report = await prisma.wormhole.findFirstOrThrow();
  expect(report.battles).toEqual([before.next]);
  const b = await prisma.riftContribution.findFirstOrThrow({ where: { userId: "b" } });
  expect(b.reward).toBe(before.commanders.find((c) => c.mine)?.reward);
  expect(b.reward).toBeGreaterThan(5);
  expect((await prisma.fleetShip.aggregate({ _sum: { count: true } }))._sum.count).toBe(8);
});

it("matches staggered ticks, escalates without replay, and never skips waves at high power", () => {
  expect([0, 69, 70, 94, 95, 99].map(tierForRoll)).toEqual([1, 1, 2, 2, 3, 3]);
  const rift = {
    openedAt: now,
    lastTickAt: now,
    signature: 1234,
    seal: 0,
    startTier: 3,
    garrison: {},
  };
  const fleets = [
    { id: "f", userId: "a", arrivalTime: now, ships: [{ type: "SENTINEL", count: 20000 }] },
  ];
  const final = simulate({ rift, fleets, entries: [] });
  expect(final.fights).toHaveLength(3);
  expect(final.closed).toBeCloseTo(+now + 10 * minute);
  const first = simulate({ rift, fleets, entries: [] }, +now + 5 * minute);
  expect(first.fights).toHaveLength(2);
  const second = simulate({
    rift: {
      ...rift,
      lastTickAt: new Date(+now + 5 * minute),
      seal: first.progress,
      garrison: first.garrison,
    },
    fleets: first.fleets,
    entries: first.entries,
  });
  expect([...first.fights, ...second.fights]).toEqual(final.fights);
  expect(second.fleets).toEqual(final.fleets);
  expect(second.closed).toBeCloseTo(final.closed!);
  expect(profile(1234, 5).waves).toHaveLength(9);
  const escalated = simulate({
    rift: { ...rift, seal: 0.5, lastTickAt: at(12) },
    fleets,
    entries: [],
  });
  expect(escalated.fights.map((f) => f.report.mark)).toEqual([0.6, 0.8]);
});

it("only recommends available ships that can reach the rift, survive and earn Flux", async () => {
  await player("a", 1);
  await open();
  const stamp = new Date();
  await prisma.wormhole.updateMany({ data: { openedAt: stamp, lastTickAt: stamp } });
  expect(await planOrder("rift", "b", "a")).toBeNull();
  expect(await planOrder("rift", "a", "a", { MINER: 1 })).toBeNull();
  expect(await planOrder("rift", "a", "a", { FIGHTER: 11 })).toBeNull();
  expect((await planOrder("rift", "a", "a", { FIGHTER: 3 }))?.plan?.destroyed).toBe(true);
  const plan = (await planOrder("rift", "a", "a"))!.plan!;
  expect(plan.destroyed).toBe(false);
  expect(plan.reward).toBe(25);
  expect(plan.ships.FIGHTER).toBeLessThanOrEqual(10);
  expect(plan.battles).toBe(1);
});

it("blocks a stale preview after the escorts withdraw without deducting ships", async () => {
  await player("a", 1);
  await player("b", 2);
  await open();
  const stamp = new Date();
  await prisma.wormhole.updateMany({ data: { openedAt: stamp, lastTickAt: stamp } });
  await join("b", 20, stamp);
  await prisma.fleetShip.updateMany({ data: { type: "SENTINEL" } });
  const preview = await planOrder("rift", "a", "a", { FIGHTER: 3 });
  expect(preview!.plan?.losses).toEqual({});
  await withdraw("rift", "b");
  await expect(
    fleetService.dispatchFleet(
      "a",
      "a",
      "rift",
      "HOLD",
      { FIGHTER: 3 },
      "STANDARD",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      0,
    ),
  ).rejects.toThrow("Rift conditions changed");
  expect(
    (await prisma.planetShip.findFirstOrThrow({ where: { planetId: "a", type: "FIGHTER" } })).count,
  ).toBe(10);
});

it("keeps earlier expeditions peaceful and pays the original share", async () => {
  await open();
  await player("a", 1);
  await join("a", 3);
  await prisma.wormhole.updateMany({ data: { signature: -1 } });
  await advanceRifts(at(2));
  expect(await prisma.wormhole.findFirstOrThrow()).toMatchObject({ isClosed: true, battles: [] });
  expect(await prisma.fleetShip.findFirstOrThrow()).toMatchObject({ count: 3 });
  expect(await prisma.user.findFirstOrThrow()).toMatchObject({ flux: 25 });
});

it("pays the actual 60/30/10 shares and caps credit across multiple origins", () => {
  const payout = prizes(
    [
      { userId: "a", work: 0.75, minutes: 10, strengthMinutes: 1000, combat: 1 },
      { userId: "b", work: 0.25, minutes: 10, strengthMinutes: 1000, combat: 2 },
    ],
    100,
  );
  expect(payout.map((e) => e.reward)).toEqual([60, 40]);
  const rift = {
    openedAt: now,
    lastTickAt: now,
    signature: 0,
    startTier: 1,
    garrison: {},
    seal: 0,
  };
  const fleets = ["a", "b", "b"].map((userId, i) => ({
    id: String(i),
    userId,
    ships: [{ type: "SENTINEL", count: i ? 200 : 2 }],
    arrivalTime: now,
  }));
  const result = simulate({ rift, fleets, entries: [] });
  expect(result.entries.map((e) => e.combat)).toEqual([30, 30]);
});
