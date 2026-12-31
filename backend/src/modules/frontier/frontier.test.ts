import { expect, it, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { jobService } from "../jobs/job.service";
import { fleetService } from "../fleet/fleet.service";
import { analyze, equipment, minute, total } from "../mining/rules";
import { advanceMining, loadOre } from "../mining/mining.service";
import { maintainFields } from "../mining/spawn";
import { fighterPlan, guards, outpost, pirates, raidReturn } from "./pirates";
import { resolveBattle } from "../combat/engine";
import { simulate } from "../combat/simulation";
import { miningOverview } from "../mining/mining.service";
import { getObjectsInBounds, getSpaceObjectResources, getTargetInfo } from "../map/map.service";
import { completePlayerSetup, createUser } from "../users/users.service";
import { admit } from "../bots/scheduler";
import { contestStats } from "../bots/admin";
import { maintainSites, resolveSite, siteDetails } from "./sites";
import { surveyStatus } from "./surveys";
import { grantFinds } from "./finds";
import { constructionSeconds } from "../buildings/buildings.config.service";
import { getCalcAvailableShips } from "../ships/ships.config.service";
import { ships } from "../../config/balance";

const later = () => new Date(Date.now() + 60 * minute);
async function home(id = "pilot", planetId = "home", x = 0) {
  await prisma.user.create({
    data: {
      id,
      isSetupComplete: true,
      riftJoinedAt: id === "pilot" ? new Date() : new Date(0),
      flux: 0,
    },
  });
  await prisma.spaceObject.create({
    data: {
      id: planetId,
      name: "Home",
      type: "PLANET",
      x,
      y: 0,
      planet: {
        create: {
          ownerId: id,
          ships: {
            create: [
              { type: "SCANNER", count: 3 },
              { type: "FIGHTER", count: 30 },
              { type: "MINER", count: 3 },
            ],
          },
        },
      },
    },
  });
}
async function site(kind = "SIGNAL", id = "target", x = 10) {
  return prisma.spaceObject.create({
    data: {
      id,
      x,
      y: 1,
      name: kind,
      type: "SITE",
      siteKind: kind,
      siteEnds: later(),
      fighters: kind === "PIRATE" ? 3 : 0,
      titanium: 300,
      silicate: 200,
      isotope: 100,
    },
  });
}
const send = (
  mission: "EXPLORE" | "ATTACK" | "MINE" | "SCAN",
  units: Record<string, number>,
  target = "target",
) => fleetService.dispatchFleet("pilot", "home", target, mission, units);
async function arrive(id: string) {
  return prisma.fleetMovement.update({
    where: { id },
    data: { startTime: new Date(Date.now() - minute), arrivalTime: new Date(Date.now() - 100) },
    include: { ships: true },
  });
}
it("pays every crossed threshold, including repeated end stages, regardless of split loads", () => {
  expect(analyze(0, 0, 4999)).toMatchObject({ flux: 0, points: 4999 });
  expect(analyze(0, 4999, 1)).toMatchObject({ flux: 1, target: 10000, points: 0 });
  expect(analyze(0, 0, 95001)).toEqual({ stage: 3, target: 30000, flux: 5, points: 1 });
  expect(equipment(["CARGO_RACKS", "COMPRESSION"]).MINER.capacity).toBe(165);
  expect(constructionSeconds(1000, 40, undefined, true)).toBe(360);
  expect(getCalcAvailableShips(1, ["ASSEMBLY"]).MINER.buildTimeInSeconds).toBe(22);
  expect(ships.MINER.cost).toMatchObject({ titanium: 160, silicate: 110, isotope: 95 });
});
it("awards each mine seam just once and honors reserved storage", async () => {
  await home();
  const finds = [3, 6, 9].map((level) => ({
    ownerId: "pilot",
    planetId: "home",
    type: "TITANIUM_MINE",
    level,
  }));
  await prisma.planet.update({
    where: { id: "home" },
    data: { storageCapacity: 610, marketRoom: { titanium: 100 } },
  });
  await Promise.all([1, 2].map(() => prisma.$transaction((tx) => grantFinds(tx, [...finds]))));
  expect(await prisma.user.findFirst()).toMatchObject({ flux: 2 });
  expect(await prisma.spaceObject.findFirst()).toMatchObject({ titanium: 510 });
  expect(await prisma.message.count()).toBe(3);
  expect(await prisma.frontierReward.findFirst()).toMatchObject({ flux: 2 });
});
it("requires a single researched scanner and resolves a shared signal only once", async () => {
  await home();
  await site();
  await expect(send("ATTACK", { FIGHTER: 1 })).rejects.toThrow();
  await expect(send("EXPLORE", { SCANNER: 1 })).rejects.toThrow(/Prospecting/);
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "PROSPECTING" } });
  await expect(send("EXPLORE", { SCANNER: 2 })).rejects.toThrow();
  await home("rival", "other", 30);
  await prisma.researchedNode.create({ data: { userId: "rival", nodeId: "PROSPECTING" } });
  const first = await arrive((await send("EXPLORE", { SCANNER: 1 })).id);
  await expect(send("EXPLORE", { SCANNER: 1 })).rejects.toThrow(/already/);
  const second = await arrive(
    (await fleetService.dispatchFleet("rival", "other", "target", "EXPLORE", { SCANNER: 1 })).id,
  );
  await Promise.all(
    [first, second].map((f) => prisma.$transaction((tx) => resolveSite(tx, f, () => 0))),
  );
  const winner = await prisma.user.findFirstOrThrow({ where: { flux: 1 } });
  const missed = winner.id === "pilot" ? "rival" : "pilot";
  expect((await surveyStatus(prisma, missed)).slots).toHaveLength(0);
  expect(
    await prisma.message.count({
      where: { recipientId: missed, title: { contains: "slot released" } },
    }),
  ).toBe(1);
  const wonAt = +(winner.id === "pilot" ? first : second).arrivalTime;
  const until = wonAt + 15 * minute;
  expect((await getObjectsInBounds(-20, 20, -20, 20)).map((o) => o.id)).toEqual(["home"]);
  await prisma.spaceObject.delete({ where: { id: "target" } });
  await prisma.fleetMovement.updateMany({ data: { status: "COMPLETED" } });
  expect((await surveyStatus(prisma, winner.id, until - 1)).slots).toEqual([
    { readyAt: until, targetId: null },
  ]);
  expect((await surveyStatus(prisma, winner.id, until)).slots).toEqual([]);
  expect(await prisma.message.count()).toBe(2);
});
it("matches each tier's forecast to actual casualties, salvage room and cargo", () => {
  for (const [i, site] of Object.values(pirates).entries()) {
    const plan = fighterPlan(site)!;
    expect(plan.count).toBe([2, 4, 7, 15, 38, 80, 160, 341, 750][i]);
    expect(plan.profit).toBeGreaterThan(0);
    const attackers = [{ type: "FIGHTER", count: plan.count }];
    const enemies = guards(site);
    const result = resolveBattle(attackers, enemies);
    expect(result.cargo).toBeGreaterThanOrEqual(total(site));
    expect(resolveBattle([{ type: "FIGHTER", count: plan.count - 1 }], enemies).cargo).toBeLessThan(
      total(site),
    );
    const payout = raidReturn(site, attackers, enemies, result);
    expect(total(payout.cargo)).toBeLessThanOrEqual(result.cargo);
    expect(payout.profit).toBe(plan.profit);
    expect(!!payout.field).toBe(i >= 4);
    if (payout.field) expect(total(payout.salvage)).toBe(0);
    const preview = simulate({
      mission: "ATTACK",
      pirate: true,
      defenseLevel: 0,
      shieldLevel: 0,
      stock: site,
      ships: { FIGHTER: plan.count },
      defenders: { FIGHTER: site.fighters, SENTINEL: site.sentinels, BULWARK: site.bulwarks },
    });
    expect(preview).toMatchObject({
      loot: payout.cargo,
      raid: { profit: plan.profit, replacement: plan.replacement },
    });
  }
});

it("fills spare cargo once, keeps protection, and pays nothing to a late arrival", async () => {
  await home();
  await site("PIRATE");
  const target = await prisma.spaceObject.update({
    where: { id: "target" },
    data: outpost("camp"),
  });
  const n = siteDetails(target)!.suggestion!;
  expect(n).toBe(4);
  await expect(send("ATTACK", { MINER: 1 })).rejects.toThrow();
  await expect(send("EXPLORE", { SCANNER: 1 })).rejects.toThrow();
  for (let i = 0; i < 2; i++) await arrive((await send("ATTACK", { FIGHTER: n })).id);
  await jobService.processFleetMovements();
  expect(await prisma.provocation.count()).toBe(0);
  expect(await prisma.fleetMovement.count({ where: { status: "RETURNING" } })).toBe(2);
  expect(total(loadOre(await prisma.fleetResource.findMany()))).toBe(600);
  expect(await prisma.message.count()).toBe(2);
  expect(await prisma.spaceObject.count({ where: { siteKind: "WRECK" } })).toBe(0);
  const spent = await prisma.spaceObject.findUniqueOrThrow({ where: { id: "target" } });
  expect(spent.siteKind).toBe("SPENT");
  expect(+spent.siteEnds! - Date.now()).toBeLessThanOrEqual(9 * minute);
});

for (const shipment of [true, false])
  it(
    "limits private leads across planets and protects " +
      (shipment ? "cargo" : "outposts") +
      " until public",
    async () => {
      await home();
      await home("rival", "other", 20);
      await prisma.spaceObject.create({
        data: {
          type: "PLANET",
          name: "Annex",
          id: "annex",
          x: -6,
          y: 0,
          planet: {
            create: { ownerId: "pilot", ships: { create: [{ type: "FIGHTER", count: 8 }] } },
          },
        },
      });
      await site("PIRATE");
      await site("PIRATE", "second", -10);
      const raid = async (id: string, origin = "home") => {
        const order = await fleetService.dispatchFleet("pilot", origin, id, "ATTACK", {
          FIGHTER: 8,
        });
        const f = await arrive(order.id);
        const rolls = [0.99, 0.1, shipment ? 0.1 : 0.6];
        await prisma.$transaction((tx) => resolveSite(tx, f, () => rolls.shift() ?? 0));
        await prisma.fleetMovement.update({ where: { id: f.id }, data: { status: "RETURNING" } });
      };
      await Promise.all([raid("target"), raid("second", "annex")]);
      const lead = await prisma.spaceObject.findUniqueOrThrow({ where: { leadOwnerId: "pilot" } });
      expect(lead.siteKind).toBe(shipment ? "CACHE" : "PIRATE");
      expect((await prisma.message.findMany()).filter((m) => JSON.parse(m.body).lead)).toHaveLength(
        1,
      );
      expect(+lead.publicAt!).toBeGreaterThan(Date.now() + 7 * minute);
      const inView = async (id: string) =>
        (await getObjectsInBounds(-25, 25, -25, 25, id)).some((o) => o.id === lead.id);
      expect(await inView("pilot")).toBe(true);
      expect(await inView("rival")).toBe(false);
      await expect(getTargetInfo(lead.x, lead.y, "other", "rival")).rejects.toThrow(/No object/);
      const dispatch = () =>
        fleetService.dispatchFleet(
          "rival",
          "other",
          lead.id,
          shipment ? "MINE" : "ATTACK",
          shipment ? { MINER: 1 } : { FIGHTER: 8 },
        );
      await expect(dispatch()).rejects.toThrow(/not found/);
      if (shipment) {
        await expect(getSpaceObjectResources(lead.id, "rival")).rejects.toThrow();
        expect(await miningOverview(lead.id, "rival")).toBeNull();
        expect(await miningOverview(lead.id, "pilot")).toBeTruthy();
      }
      await prisma.spaceObject.update({ where: { id: lead.id }, data: { publicAt: new Date(0) } });
      expect(await inView("rival")).toBe(true);
      const rival = await dispatch();
      if (!shipment) {
        await raid(lead.id);
        expect(await prisma.spaceObject.count({ where: { leadOwnerId: "pilot" } })).toBe(1);
        expect(
          (await prisma.message.findMany()).filter((m) => JSON.parse(m.body).lead),
        ).toHaveLength(1);
      }
      await arrive(rival.id);
      await jobService.processFleetMovements();
      const deadline = new Date(+lead.siteEnds! + minute);
      await advanceMining(deadline);
      await maintainFields(deadline);
      await maintainSites(deadline);
      expect(await prisma.spaceObject.count({ where: { leadOwnerId: "pilot" } })).toBe(0);
    },
  );

it("keeps major debris public and separate from the raid cargo", async () => {
  await home();
  await site("PIRATE");
  await prisma.spaceObject.update({ where: { id: "target" }, data: outpost("fortress") });
  await prisma.planetShip.updateMany({ where: { type: "FIGHTER" }, data: { count: 38 } });
  const f = await arrive((await send("ATTACK", { FIGHTER: 38 })).id);
  await prisma.$transaction((tx) => resolveSite(tx, f, () => 0.99));
  await prisma.fleetMovement.update({ where: { id: f.id }, data: { status: "RETURNING" } });
  expect(total(loadOre(await prisma.fleetResource.findMany()))).toBe(5400);
  const target = await prisma.spaceObject.findUniqueOrThrow({ where: { id: "target" } });

  const debris = await prisma.spaceObject.findFirstOrThrow({ where: { siteKind: "WRECK" } });
  expect(
    Math.max(Math.abs(debris.x - target.x), Math.abs(debris.y - target.y)),
  ).toBeGreaterThanOrEqual(4);
  expect(total(debris)).toBeGreaterThanOrEqual(1000);
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "SALVAGE" } });
  const miner = await send("MINE", { MINER: 1 }, debris.id);
  expect(miner.miningRate).toBe(equipment([]).MINER.rate * 1.5);
  await arrive(miner.id);
  await advanceMining(later());
  await maintainFields(later());
  expect(await prisma.spaceObject.count({ where: { type: "ASTEROID" } })).toBe(0);
  await prisma.fleetMovement.update({
    where: { id: miner.id },
    data: { returnArrivalTime: new Date() },
  });
  await jobService.processFleetMovements();
  expect(await contestStats()).toEqual([]); // Temporary sites never inflate asteroid supply.
  await prisma.fleetMovement.update({ where: { id: miner.id }, data: { miningGrade: 1 } });
  expect(await contestStats()).toMatchObject([{ trips: 1, utilization: 100 }]);
});
it("rejects arrivals after expiry and makes a revealed deposit shared and temporary", async () => {
  await home();
  await site();
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "PROSPECTING" } });
  const f = await arrive((await send("EXPLORE", { SCANNER: 1 })).id);
  await prisma.$transaction((tx) => resolveSite(tx, f, () => 0.9));
  await prisma.fleetMovement.update({ where: { id: f.id }, data: { status: "RETURNING" } });
  expect(await prisma.asteroid.count()).toBe(1);
  await prisma.spaceObject.update({ where: { id: "target" }, data: { siteEnds: new Date() } });
  await expect(send("MINE", { MINER: 1 })).rejects.toThrow(/closes/);
  await advanceMining(later());
  await maintainFields(later());
  expect(await prisma.asteroid.count()).toBe(0);
});
it("starts a fresh 150-pilot universe only after human setup and populates sites idempotently", async () => {
  vi.stubEnv("SOLARA_ROSTER", "150");
  vi.stubEnv("SOLARA_BOTS", "1");
  try {
    await createUser("human");
    expect(await admit()).toBe(false);
    await completePlayerSetup("human", "Nova", "Harvester");
    expect(await admit()).toBe(true);
    expect(await prisma.botPilot.count()).toBe(150);
    expect(await prisma.planet.count({ where: { ownerId: { not: "SYSTEM" } } })).toBe(151);
    await maintainSites();
    const sites = await prisma.spaceObject.findMany({ where: { type: "SITE" } });
    const settled = sites.filter((s) => s.siteKind === "SIGNAL").length;
    expect(settled).toBeGreaterThan(15);
    const patrols = sites.filter((s) => s.siteSlot?.includes("/LOCAL/"));
    expect(patrols.length).toBeGreaterThanOrEqual(settled);
    expect(patrols.length).toBeLessThanOrEqual(settled * 3);
    expect(patrols.every((p) => siteDetails(p)!.suggestion! <= 4)).toBe(true);
    expect(sites.filter((s) => s.siteKind === "PIRATE")).toHaveLength(settled + patrols.length);
    const positions = await prisma.spaceObject.findMany({ select: { id: true, x: true, y: true } });
    expect(
      sites.every((site) =>
        positions.every(
          (o) => o.id === site.id || Math.max(Math.abs(o.x - site.x), Math.abs(o.y - site.y)) >= 4,
        ),
      ),
    ).toBe(true);
    await maintainSites();
    expect(await prisma.spaceObject.count({ where: { type: "SITE" } })).toBe(sites.length);
    expect(await admit()).toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
}, 65000);
it("serializes empire-wide slots and keeps failed orders, espionage and anomalies out of them", async () => {
  await home();
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "PROSPECTING" } });
  await prisma.spaceObject.create({
    data: {
      id: "moon",
      type: "PLANET",
      name: "Moon",
      x: 4,
      planet: { create: { ownerId: "pilot", ships: { create: { type: "SCANNER", count: 5 } } } },
    },
  });
  await home("rival", "other", 30);
  await prisma.spaceObject.create({
    data: { id: "black", type: "BLACK_HOLE", name: "Black hole", x: 20 },
  });
  for (let i = 0; i < 4; i++) await site("SIGNAL", "s" + i, 10 + i * 5);
  await prisma.spaceObject.update({ where: { id: "s3" }, data: { siteEnds: new Date() } });
  await expect(send("EXPLORE", { SCANNER: 1 }, "s3")).rejects.toThrow(/closes/);
  const orders = await Promise.allSettled(
    ["moon", "home", "moon"].map((origin, i) =>
      fleetService.dispatchFleet("pilot", origin, "s" + i, "EXPLORE", { SCANNER: 1 }),
    ),
  );
  expect(orders.filter((o) => o.status === "fulfilled")).toHaveLength(2);
  expect(orders.find((o) => o.status === "rejected")).toMatchObject({
    reason: expect.objectContaining({ message: expect.stringMatching(/survey analysis/) }),
  });
  const ships = await prisma.planetShip.aggregate({
    where: { planetId: { in: ["moon", "home"] }, type: "SCANNER" },
    _sum: { count: true },
  });
  expect(ships._sum.count).toBe(6);
  await send("EXPLORE", { SCANNER: 1 }, "black");
  await send("SCAN", { SCANNER: 1 }, "other");
  const { slots } = await surveyStatus(prisma, "pilot");
  expect(slots).toHaveLength(2);
  await prisma.spaceObject.update({
    where: { id: slots[0].targetId! },
    data: { siteKind: "SPENT" },
  });
  expect((await surveyStatus(prisma, "pilot")).slots).toHaveLength(1);
  const rejected = orders.findIndex((o) => o.status === "rejected");
  await fleetService.dispatchFleet("pilot", "moon", "s" + rejected, "EXPLORE", { SCANNER: 1 });
  expect((await surveyStatus(prisma, "pilot")).slots).toHaveLength(2);
});
