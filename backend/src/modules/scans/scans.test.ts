import app from "../../app";
import request from "supertest";
import { it, expect, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { fleetService } from "../fleet/fleet.service";
import { jobService } from "../jobs/job.service";
import { forecast, resolve, defense, assessment } from "./rules";
import { mergeReport, recordIntel } from "./scan.service";
import { getSpaceObjectReport } from "../map/map.service";
import { profileKey } from "../users/names";

async function setup() {
  for (const [id, x] of [
    ["alice", 0],
    ["bob", 12],
  ] as const) {
    await prisma.user.create({ data: { id, displayName: id, isSetupComplete: true, riftJoinedAt: new Date(0) } });
    await prisma.spaceObject.create({
      data: {
        id,
        x,
        y: 0,
        type: "PLANET",
        name: id,
        titanium: 500,
        planet: {
          create: {
            ownerId: id,
            ships: { create: { type: "SCANNER", count: 100 } },
            buildings: { create: { type: "HOUSING_BLOCK", level: 1 } },
          },
        },
      },
    });
  }
}
const send = (n: number, mode = "STANDARD") =>
  fleetService.dispatchFleet("alice", "alice", "bob", "SCAN", { SCANNER: n }, mode);
async function finish(f: { id: string; startTime: Date; arrivalTime: Date }) {
  const duration = +f.arrivalTime - +f.startTime;
  await prisma.fleetMovement.update({
    where: { id: f.id },
    data: { startTime: new Date(Date.now() - duration - 500), arrivalTime: new Date(Date.now() - 500) },
  });
  await jobService.processFleetMovements();
  return prisma.fleetMovement.findUniqueOrThrow({ where: { id: f.id }, include: { ships: true } });
}
it("applies the intelligence thresholds, losses and independent identification", () => {
  expect(defense(100)).toBe(25);
  expect([1, 2, 4, 8, 12].map((n) => assessment(n, "QUICK", 8).level)).toEqual([0, 1, 2, 3, 4]);
  expect(resolve(30, "DEEP", 100, () => 0)).toMatchObject({ level: 4, identified: true, losses: 0 });
  expect(resolve(5, "QUICK", 100, () => 0.999)).toMatchObject({ level: 0, losses: 5, detected: false });
  expect(forecast(5, "STANDARD").expected).toBeNull();
  expect(forecast(10, "DEEP", "High").expected).toBe("Military");
});
it("validates orders and allows only one simultaneous outbound scan per target", async () => {
  await setup();
  for (const n of [0, 1.5, -1, 101]) await expect(send(n)).rejects.toThrow();
  await expect(send(2, "INVALID")).rejects.toThrow();
  await expect(
    fleetService.dispatchFleet("alice", "alice", "bob", "SCAN", { SCANNER: 1, FIGHTER: 1 }),
  ).rejects.toThrow();
  await expect(
    fleetService.dispatchFleet("alice", "alice", "alice", "SCAN", { SCANNER: 1 }),
  ).rejects.toThrow();
  const pair = await Promise.allSettled([send(5), send(10)]);
  expect(pair.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await prisma.fleetMovement.count()).toBe(1);
});
it("separates scan duration from flight, and preserves timestamped sections on partial and failed retries", async () => {
  await setup();
  const full = await send(30, "DEEP");
  expect(+full.arrivalTime - +full.startTime).toBe(240000);
  expect(+full.operateAt - +full.startTime).toBe(120000);
  await prisma.fleetMovement.update({
    where: { id: full.id },
    data: { operateAt: new Date(Date.now() - 1000) },
  });
  await jobService.processFleetMovements();
  expect((await prisma.fleetMovement.findUniqueOrThrow({ where: { id: full.id } })).status).toBe(
    "OPERATING",
  );
  expect(await getSpaceObjectReport("alice", "bob")).toBeNull();
  await expect(send(5)).rejects.toThrow();
  const beforeReturn = Date.now();
  const back = await finish(full);
  expect(back.status).toBe("RETURNING");
  // The return starts when the worker resolves the scan, even on a late tick.
  expect(+back.returnArrivalTime!).toBeGreaterThanOrEqual(beforeReturn + 120000);
  expect(+back.returnArrivalTime!).toBeLessThanOrEqual(Date.now() + 120000);
  const first = (await getSpaceObjectReport("alice", "bob"))!.data as any;
  expect(first).toMatchObject({
    level: 4,
    shipsAway: [],
    shipsOnPlanet: [{ type: "SCANNER", count: 100 }],
  });
  await prisma.spaceObject.update({ where: { id: "bob" }, data: { titanium: 200 } });
  await finish(await send(8, "QUICK"));
  const second = (await getSpaceObjectReport("alice", "bob"))!.data as any;
  expect(second.level).toBe(1);
  expect(second.resources.titanium).toBe(200);
  expect(second.times.shipsOnPlanet).toEqual(first.times.shipsOnPlanet);
  expect(second.times.resources).not.toEqual(first.times.resources);
  await finish(await send(5, "QUICK"));
  const last = (await getSpaceObjectReport("alice", "bob"))!.data as any;
  expect(last).toMatchObject({
    failed: true,
    resistance: "High",
    times: second.times,
    resources: second.resources,
  });
  expect(last.retry).toBeGreaterThan(5);
  const reports = await prisma.message.findMany({ where: { recipientId: "alice" } });
  expect(reports.filter((m) => JSON.parse(m.body).report.shipsOnPlanet)).toHaveLength(1);
});
it("sends an anonymous warning without the origin, and returns only surviving probes", async () => {
  await setup();
  const f = await send(10);
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValueOnce(0)
    .mockReturnValueOnce(0)
    .mockReturnValue(0.999);
  try {
    await finish(f);
  } finally {
    random.mockRestore();
  }
  const warning = await prisma.message.findFirstOrThrow({ where: { recipientId: "bob" } });
  expect(warning.body).not.toContain("alice");
  expect(warning.body).not.toContain(profileKey("alice"));
  const result = await prisma.fleetMovement.findUniqueOrThrow({
    where: { id: f.id },
    include: { ships: true },
  });
  await prisma.fleetMovement.update({ where: { id: f.id }, data: { returnArrivalTime: new Date(0) } });
  await jobService.processFleetMovements();
  expect((await prisma.planetShip.findFirstOrThrow({ where: { planetId: "alice" } })).count).toBe(
    90 + result.ships[0].count,
  );
});
it("preserves old report dates and never carries intel across changes in ownership", () => {
  const old = { data: { ownerId: "bob", buildings: [] }, createdAt: new Date(0) };
  expect(mergeReport(old, "bob", {}, new Date()).times.buildings).toBe(old.createdAt.toISOString());
  expect(mergeReport(old, "eve", {}, new Date()).buildings).toBeUndefined();
});
it("limits previews to recorded resistance and keeps live stocks off the map", async () => {
  await setup();
  const api = request(app);
  const bounds = await api.get("/api/map/objects?minX=7&minY=-5&maxX=17&maxY=5").expect(200);
  expect(bounds.body.data[0]).not.toHaveProperty("titanium");
  await api.get("/api/map/objects/bob/resources").expect(404);
  const url = "/api/map/objects/bob/report?mode=STANDARD&count=10";
  const unknown = await api.get(url).expect(200);
  expect(unknown.body.forecast.expected).toBeNull();
  const userId = "test-user-buildings";
  await prisma.user.create({ data: { id: userId } });
  await prisma.scanReport.create({
    data: { userId, planetId: "bob", data: { ownerId: "bob", resistance: "High" } },
  });
  const before = await api.get(url).expect(200);
  expect(before.body.forecast.expected).toBe("Buildings");
  await prisma.planetShip.updateMany({ where: { planetId: "bob" }, data: { count: 0 } });
  expect((await api.get(url)).body).toEqual(before.body);
  await prisma.planet.update({ where: { id: "bob" }, data: { ownerId: "alice" } });
  expect((await api.get(url)).body.forecast.expected).toBeNull();
});
it("reveals a detected origin only on identification and predicts the return of a fleet away", async () => {
  await setup();
  const other = await fleetService.dispatchFleet("bob", "bob", "alice", "SCAN", { SCANNER: 3 }, "DEEP");
  const mine = await send(30, "DEEP");
  const rng = vi.spyOn(Math, "random").mockReturnValue(0);
  try {
    await finish(mine);
  } finally {
    rng.mockRestore();
  }
  const msg = await prisma.message.findFirstOrThrow({ where: { recipientId: "bob" } });
  expect(JSON.parse(msg.body)).toMatchObject({
    commander: { name: "alice", key: profileKey("alice") },
    origin: { id: "alice", x: 0 },
  });
  const inbox = await prisma.message.findFirstOrThrow({ where: { recipientId: "alice" } });
  expect(JSON.parse(inbox.body)).toMatchObject({
    owner: { name: "bob", key: profileKey("bob") },
    target: { x: 12, y: 0 },
    report: { shipsAway: [{ target: { name: "alice", x: 0, y: 0 } }] },
  });
  const report = (await getSpaceObjectReport("alice", "bob"))!.data as any;
  expect(report.shipsAway[0]).toMatchObject({
    targetName: "alice",
    returnAt: new Date(+other.arrivalTime + 120000).toISOString(),
  });
  expect(report.shipsOnPlanet[0].count).toBe(97);
});

it("keeps probe history and military ages separate when raids and partial scans alternate", async () => {
  await setup();
  await finish(await send(30, "DEEP"));
  await finish(await send(5, "QUICK"));
  const old = (await getSpaceObjectReport("alice", "bob"))!;
  const probe = old.data as any;
  const before = await prisma.message.count({ where: { tags: { has: "scan" } } });
  await prisma.planetShip.create({ data: { planetId: "alice", type: "FIGHTER", count: 100 } });
  await finish(await fleetService.dispatchFleet("alice", "alice", "bob", "ATTACK", { FIGHTER: 100 }));
  const battle = (await getSpaceObjectReport("alice", "bob"))!;
  const saved = battle.data as any;
  expect(saved).toMatchObject({
    failed: true, resistance: "High", count: 5, probeAt: old.createdAt.toISOString(),
    shipsOnPlanet: probe.shipsOnPlanet, shipsAway: probe.shipsAway,
    times: {
      resources: battle.createdAt.toISOString(), buildings: battle.createdAt.toISOString(),
      shipsOnPlanet: probe.times.shipsOnPlanet, shipsAway: probe.times.shipsAway,
    },
    resources: { titanium: 0 }, buildings: [{ type: "HOUSING_BLOCK", level: 1 }],
  });
  expect(await prisma.message.count({ where: { tags: { has: "scan" } } })).toBe(before);
  expect(await getSpaceObjectReport("bob", "bob")).toBeNull();
  await prisma.spaceObject.update({ where: { id: "bob" }, data: { titanium: 99 } });
  await finish(await send(2, "QUICK"));
  const later = (await getSpaceObjectReport("alice", "bob"))!;
  expect(later.data).toMatchObject({
    level: 1, resources: { titanium: 99 }, buildings: saved.buildings,
    times: { buildings: saved.times.buildings, shipsOnPlanet: saved.times.shipsOnPlanet },
  });
  await prisma.$transaction(tx =>
    recordIntel(tx, "alice", "bob", "bob", { resources: { titanium: 1 } }, old.createdAt),
  );
  expect((await getSpaceObjectReport("alice", "bob"))!.data).toEqual(later.data);
  await prisma.planet.update({ where: { id: "bob" }, data: { ownerId: "alice" } });
  expect(await getSpaceObjectReport("alice", "bob")).toBeNull();
});
