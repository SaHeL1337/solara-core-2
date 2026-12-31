import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { colony } from "../../tests/colony";
import { spec } from "../rifts/rules";
import { jobService } from "../jobs/job.service";
import { fleetService } from "../fleet/fleet.service";
import { resolveSite } from "./sites";
import { surveyStatus } from "./surveys";
import { encounter, manifest, routes, suggest, weather } from "./expedition";
import { resolveExpedition, expeditionStats, preview, discoveries } from "./voyages";
import { minute, total } from "../mining/rules";
import { getObjectsInBounds } from "../map/map.service";
import { career } from "../chronicle/career";
import { profileKey } from "../users/names";
import { surveyFind } from "./encounters";

const home = async () => {
  await colony("home", "Pilot", 10, {
    SCANNER: 6,
    MINER: 20,
    FIGHTER: 10,
    EXCAVATOR: 1,
    DREADNOUGHT: 2,
  });
  await prisma.spaceObject.create({
    data: { id: "hole", name: "Hole", x: 22, y: 10, type: "BLACK_HOLE" },
  });
};
const send = (ships: Record<string, number> = { SCANNER: 1 }, mode = "RECON", p = "home") =>
  fleetService.dispatchFleet(
    "Pilot",
    p,
    "hole",
    "EXPLORE",
    ships,
    undefined,
    undefined,
    undefined,
    undefined,
    mode,
  );
const f = (id: string) =>
  prisma.fleetMovement.findUniqueOrThrow({
    where: { id },
    include: { ships: true, resources: true },
  });

it("uses the same rotating conditions and only offers unlocked, stationed ships", async () => {
  await home();
  const p = await preview("Pilot", "home", "hole");
  expect(p?.choices.map((c) => c.id)).toEqual(["RECON"]);
  expect(p?.ships.map((s) => s.type).sort()).toEqual(["FIGHTER", "MINER", "SCANNER"]);
  expect(weather("hole", p!.changes - 1).condition).toBe(p!.condition);
  expect(weather("hole", p!.changes).condition).not.toBe(p!.condition);
  await expect(send(undefined, "DEEP")).rejects.toThrow(/Research/);
  await expect(send({ SCANNER: 1, DREADNOUGHT: 1 })).rejects.toThrow(/eligible/);
  await expect(send({ SCANNER: 1, EXCAVATOR: 1 })).rejects.toThrow(/eligible/);
  await expect(send({ SCANNER: 0 })).rejects.toThrow(/Scanner/);
  await colony("second", "Pilot", 4, { SCANNER: 1 });
  const launched = await Promise.allSettled(
    ["home", "second"].map((p) => send(undefined, "RECON", p)),
  );
  expect(launched.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await surveyStatus(prisma, "Pilot")).slots).toEqual([]);
  await prisma.researchedNode.createMany({
    data: ["PROSPECTING", "ANALYSIS", "DEEP_MINING", "LOGISTICS"].map((nodeId) => ({
      userId: "Pilot",
      nodeId,
    })),
  });
  expect((await preview("Pilot", "home", "hole"))?.choices).toHaveLength(3);
  await send(undefined, "STANDARD");
  await send(undefined, "DEEP");
  await expect(send()).rejects.toThrow(/return/);
});
it("separates dwell, flight and analysis, settles once, returns survivors and reports actual stored cargo", async () => {
  await home();
  const { id } = await send();
  let a = await f(id);
  expect(+a.operateAt! - +a.startTime).toBe(120000);
  expect(+a.arrivalTime - +a.operateAt!).toBe(15 * minute);
  const shift = async (seconds: number) =>
    prisma.fleetMovement.update({
      where: { id },
      data: {
        startTime: new Date(Date.now() - seconds * 1000),
        operateAt: new Date(Date.now() + (120 - seconds) * 1000),
        arrivalTime: new Date(Date.now() + (1020 - seconds) * 1000),
      },
    });
  await shift(130);
  await jobService.processFleetMovements();
  expect((await f(id)).status).toBe("OPERATING");
  expect((await surveyStatus(prisma, "Pilot")).slots).toHaveLength(0);
  await shift(1021);
  await Promise.all([jobService.processFleetMovements(), jobService.processFleetMovements()]);
  a = await f(id);
  expect(a.status).toBe("RETURNING");
  expect(+a.returnArrivalTime! - +a.departedAt!).toBe(120000);
  expect(a.resources).toHaveLength(3);
  await expect(send()).rejects.toThrow(/return/);
  await prisma.planet.update({
    where: { id: "home" },
    data: { storageCapacity: 3010, marketRoom: { titanium: 10 } },
  });
  await prisma.fleetMovement.update({ where: { id }, data: { returnArrivalTime: new Date(0) } });
  await jobService.processFleetMovements();
  await jobService.processFleetMovements();
  expect((await f(id)).status).toBe("COMPLETED");
  expect((await prisma.planetShip.findFirstOrThrow({ where: { type: "SCANNER" } })).count).toBe(6);
  expect(await prisma.message.count()).toBe(1);
  const report = JSON.parse((await prisma.message.findFirstOrThrow()).body);
  expect(report.received.titanium).toBe(0);
  expect(total(report.lost)).toBeGreaterThan(0);
  expect(await expeditionStats("Pilot")).toMatchObject({
    count: 1,
    best: total(report.received),
    flux: report.flux,
  });
});
it("publishes exceptional returns only after delivery and never counts them as raids", async () => {
  await home();
  const { id } = await send();
  const a = await f(id);
  await prisma.$transaction((tx) => resolveExpedition(tx, a, () => 0));
  expect(await prisma.chronicle.count()).toBe(0);
  await prisma.fleetMovement.update({ where: { id }, data: { returnArrivalTime: new Date(0) } });
  await jobService.processFleetMovements();
  const c = await prisma.chronicle.findFirstOrThrow();
  expect(c.kind).toBe("expedition");
  expect(+c.publish! - +c.ended).toBe(15 * minute);
  expect((await career(profileKey("Pilot"), c.publish!)).best.raid).toBeUndefined();
  expect((await expeditionStats("Pilot")).flux).toBe(c.tier);
});
it("keeps a Scanner alive, applies commander bonuses and bounds casualties across every route", () => {
  for (const r of routes) {
    const home = { SCANNER: 8, MINER: 60, FIGHTER: 20 };
    const fleet = Object.entries(suggest(r, home, 0)).map(([type, count]) => ({ type, count }));
    const m = manifest(r, "hole", 0, [], null, 0);
    for (let n = 0; n < 100; n++) {
      const result = encounter(m, fleet, () => n / 100);
      expect(total(result.stock)).toBeGreaterThan(0);
      expect(result.losses.reduce((s, u) => s + u.count, 0)).toBeLessThanOrEqual(3);
      expect(encounter(m, [{ type: "SCANNER", count: 1 }], () => n / 100).losses).toHaveLength(0);
    }
  }
  const m = { ...manifest(routes[1], "hole", 0, [], null, 0), condition: "Hostile" as const };
  const units = [
    { type: "SCANNER", count: 1 },
    { type: "MINER", count: 20 },
  ];
  expect(
    total(encounter({ ...m, playerClass: "Harvester" }, units, () => 0.55).stock),
  ).toBeGreaterThan(total(encounter(m, units, () => 0.55).stock));
  expect(encounter(m, units, () => 0.1).losses.length).toBeGreaterThan(0);
  expect(encounter({ ...m, playerClass: "Bastion" }, units, () => 0.1).losses).toHaveLength(0);
});
it("pays every successful signal, reserves it through the follow-up flight, then reveals it publicly", async () => {
  for (let i = 0; i < 100; i++) {
    const find = surveyFind(0, () => i / 100);
    expect(find.flux || (find.sample && total(find.sample))).toBeGreaterThan(0);
  }
  await home();
  await colony("rival", "Other", 14, { MINER: 1 });
  await prisma.researchedNode.create({ data: { nodeId: "PROSPECTING", userId: "Pilot" } });
  await prisma.spaceObject.create({
    data: {
      id: "signal",
      x: 24,
      y: 10,
      name: "Signal",
      type: "SITE",
      siteKind: "SIGNAL",
      siteEnds: new Date(Date.now() + 60 * minute),
    },
  });
  const { id } = await fleetService.dispatchFleet("Pilot", "home", "signal", "EXPLORE", {
    SCANNER: 1,
  });
  const a = await f(id);
  const start = Date.now();
  await prisma.$transaction((tx) => resolveSite(tx, a, () => 0.85));
  const [lead] = await discoveries("Pilot");
  expect(lead.ships).toEqual({ MINER: 20 });
  expect(+lead.publicAt! - start).toBeGreaterThanOrEqual(600000 + lead.seconds * 1000);
  expect(+lead.expires! - +lead.publicAt!).toBe(45 * minute);
  expect(
    (await prisma.spaceObject.findUniqueOrThrow({ where: { id: "home" } })).titanium,
  ).toBeGreaterThan(3000);
  const visible = async () => (await getObjectsInBounds(23, 25, 9, 11, "Other")).length;
  expect(await visible()).toBe(0);
  const mine = () => fleetService.dispatchFleet("Other", "rival", "signal", "MINE", { MINER: 1 });
  await expect(mine()).rejects.toThrow(/not found/);
  await prisma.spaceObject.update({ where: { id: "signal" }, data: { publicAt: new Date(0) } });
  expect(await visible()).toBe(1);
  await mine();
});

it("filters specialist ships for each class even when stale hulls exist and offers common escorts", async () => {
  await home();
  await prisma.planetShip.createMany({
    data: ["BATTLESHIP", "BULWARK", "SENTINEL"].map((type) => ({
      planetId: "home",
      type,
      count: 6,
    })),
  });
  for (const [playerClass, expected] of [
    ["Harvester", []],
    ["Bastion", ["DREADNOUGHT", "BULWARK"]],
    ["Commander", ["BATTLESHIP"]],
  ] as const) {
    await prisma.user.update({ where: { id: "Pilot" }, data: { playerClass } });
    const plan = await preview("Pilot", "home", "hole");
    expect(plan!.ships.map((s) => s.type).sort()).toEqual(
      ["MINER", "FIGHTER", "SCANNER", "SENTINEL", ...expected].sort(),
    );
    const invalid = playerClass === "Commander" ? "DREADNOUGHT" : "BATTLESHIP";
    await expect(send({ SCANNER: 1, [invalid]: 1 })).rejects.toThrow(/eligible/);
  }
  const units = [
    { type: "SCANNER", count: 1 },
    { type: "FIGHTER", count: 1 },
  ];
  const m = { ...manifest(routes[1], "hole", 0, [], null, 0), condition: "Hostile" as const };
  expect(encounter(m, units, () => 0.1).title).toBe("Pirate ambush");
  expect(encounter({ ...m, playerClass: "Commander" }, units, () => 0.1).title).toBe(
    "Pirate ambush repelled",
  );
});
it("releases only lost crew, and an uncharted belt starts its private timer on landing", async () => {
  await home();
  await prisma.researchedNode.createMany({
    data: [
      { nodeId: "PROSPECTING", userId: "Pilot" },
      { nodeId: "ANALYSIS", userId: "Pilot" },
    ],
  });
  const planet = () => prisma.planet.findUniqueOrThrow({ where: { id: "home" } });
  const before = await planet();
  const wing = await send({ SCANNER: 1, MINER: 5 }, "STANDARD");
  const a = await f(wing.id);
  const hostile = { ...a, expedition: { ...(a.expedition as object), condition: "Hostile" } };
  await prisma.$transaction((tx) => resolveExpedition(tx, hostile, () => 0.1));
  expect((await planet()).population).toBe(before.population + spec("MINER").cost.population);
  expect((await f(a.id)).ships.find((s) => s.type === "MINER")?.count).toBe(4);
  const belt = await f((await send()).id);
  await prisma.$transaction((tx) => resolveExpedition(tx, belt, () => 0.83));
  expect(await discoveries("Pilot")).toHaveLength(0);
  await prisma.fleetMovement.updateMany({ data: { returnArrivalTime: new Date() } });
  await jobService.processFleetMovements();
  expect(await discoveries("Pilot")).toMatchObject([
    { name: "Uncharted belt", materials: 15000, origin: "home" },
  ]);
  expect((await prisma.planetShip.findFirstOrThrow({ where: { type: "MINER" } })).count).toBe(19);
});
