import fs from "node:fs/promises";
import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { colony } from "../../tests/colony";
import { jobService } from "../jobs/job.service";
import { completed, evidence, overdue, probePool } from "../jobs/health";
import { ResourceService } from "../resources/resourc.service";
import * as readiness from "./readiness";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const now = 1_800_000_000;
const game = {
  at: now - 60, incidents: {}, botsEnabled: false,
  lastSuccess: Object.fromEntries(["worker", "buildings", "ships", "research", "arrivals", "returns",
    "sampling", "api_errors", "database", "production", "settlement"].map(name => [name, now - 75])),
};

it("serves only readiness, even when diagnostics contain private data or the probe fails", async () => {
  vi.spyOn(process, "uptime").mockReturnValue(500);
  vi.spyOn(Date, "now").mockReturnValue(now * 1000);
  const read = vi.spyOn(fs, "readFile").mockResolvedValue(JSON.stringify({ game, private: "hidden" }));
  const db = vi.spyOn(readiness, "databaseReady").mockResolvedValue(true);
  await request(app).get("/api/ready").expect("Cache-Control", /no-store/).expect(200, "OK");
  db.mockResolvedValue(false);
  await request(app).get("/api/ready").expect(503, "Unavailable");
  db.mockResolvedValue(true);
  read.mockResolvedValue(JSON.stringify({ game: { ...game, incidents: { worker: "critical" } } }));
  await request(app).get("/api/ready").expect(503, "Unavailable");
  read.mockRejectedValue(new Error("hidden path"));
  await request(app).get("/api/ready").expect("Cache-Control", /no-store/).expect(503, "Unavailable");
  await request(app).get("/api/health").expect(200, "OK");
});

it("grades stale evidence, boot grace and individual warnings independently of GitHub", () => {
  const { processingReady, gameHealth } = readiness;
  expect(processingReady(null, now, 10)).toBe(true);
  expect(processingReady(null, now, 181)).toBe(false);
  expect(processingReady(game, now, 181)).toBe(true);
  expect(processingReady({ ...game, at: now - 181 }, now, 181)).toBe(false);
  const stopped = { ...game, lastSuccess: { ...game.lastSuccess, worker: now - 241 } };
  expect(processingReady(stopped, now, 181)).toBe(false);
  expect(gameHealth(stopped, now).status).toBe("critical");
  expect(processingReady({ ...game, lastSuccess: {} }, now, 181)).toBe(false);
  const degraded = { ...game, private: "hidden", incidents: { bots: "warning", research: "warning" },
    overdue: { research: { count: 1, oldestSeconds: 100, user: "hidden" } } };
  expect(processingReady(degraded, now, 181)).toBe(true);
  const report = gameHealth(degraded, now);
  expect(report.status).toBe("degraded");
  expect(JSON.stringify(report)).not.toContain("hidden");
  expect(report.checks.find(c => c.name === "bots")?.status).toBe("disabled");
  expect(report.checks.find(c => c.name === "research")).toMatchObject({ overdue: 1, oldestSeconds: 100 });
  const stale = gameHealth(degraded, now + 180);
  expect(stale.status).toBe("stale");
  expect(stale.checks.every(c => c.status === "unavailable" && c.overdue === null)).toBe(true);
});

it("shares a timed-out database probe and recovers after the cache interval", async () => {
  const db = probePool();
  try {
    expect((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only).toBe("on");
    const query = vi.fn().mockImplementationOnce(() => db.query("SELECT pg_sleep(3)"))
      .mockImplementation(() => db.query("SELECT 1"));
    const check = readiness.cachedProbe(query);
    const started = Date.now();
    expect(await Promise.all([check(), check(), check()])).toEqual([false, false, false]);
    expect(Date.now() - started).toBeLessThan(2500);
    expect(query).toHaveBeenCalledOnce();
    vi.spyOn(Date, "now").mockReturnValue(started + 5100);
    expect(await check()).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  } finally {
    await db.end();
  }
});

it("tracks repeated internal failures despite a fresh outer heartbeat", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await colony("home", "pilot", 10);
  // A conflicting unlock fails inside the real transaction and rolls back
  // its queue claim. The worker catches the exception and continues ticking.
  const node = { userId: "pilot", nodeId: "test" };
  await prisma.researchedNode.create({ data: node });
  await prisma.researchQueue.create({ data: {
    ...node, durationSec: 10, costFlux: 1, finishedAt: new Date(0), status: "BUILDING",
  } });
  const time = vi.spyOn(Date, "now");
  for (const step of [0, 15, 30]) {
    time.mockReturnValue((now + step) * 1000);
    await jobService.processCompletedResearch();
    await expect(ResourceService.sync("missing", {})).rejects.toThrow();
    completed("worker");
  }
  expect(evidence().lastSuccess.worker).toBe(now + 30);
  expect(evidence().repeated).toEqual(expect.arrayContaining(["production", "research"]));
  time.mockReturnValue((now + 220) * 1000);
  expect(evidence().repeated).toEqual([]);
});

it("samples only due work, counts active ships by next hull and never settles stocks or orders", async () => {
  const db = probePool();
  try {
    await colony("home", "pilot", 10);
    const at = (delta: number) => new Date((now + delta) * 1000);
    const old = at(-200);
    const fleet = { userId: "pilot", targetId: "home", missionType: "ATTACK" as const, arrivalTime: old };
    await prisma.fleetMovement.createMany({ data: [
      { ...fleet, status: "HOLDING" }, { ...fleet, status: "COMPLETED" },
      { ...fleet, status: "OPERATING", missionType: "MINE" },
      { ...fleet, status: "OPERATING", missionType: "SCAN", arrivalTime: at(4) },
      { ...fleet, status: "EN_ROUTE", arrivalTime: at(-3) },
      { ...fleet, status: "RETURNING", returnArrivalTime: at(100) },
    ] });
    const ship = { planetId: "home", shipType: "MINER", durationSec: 60, quantity: 5, completedCount: 2,
      position: 0, costTitanium: 0, costSilicate: 0, costIsotope: 0, startedAt: old, status: "BUILDING" as const };
    await prisma.shipQueue.createMany({ data: [
      { ...ship, pausedAt: at(-180) }, { ...ship, status: "PENDING" }, { ...ship, startedAt: at(-40) },
    ] });
    const research = { userId: "pilot", nodeId: "test", durationSec: 10, costFlux: 1, finishedAt: old };
    await prisma.researchQueue.create({ data: { ...research, status: "PENDING" } });
    const stock = await prisma.spaceObject.findUniqueOrThrow({ where: { id: "home" } });
    expect(await overdue(db, at(0))).toEqual({});
    await prisma.fleetMovement.createMany({ data: [
      { ...fleet, status: "EN_ROUTE", missionType: "MINE" },
      { ...fleet, status: "OPERATING", missionType: "SCAN", arrivalTime: at(-100) },
      { ...fleet, status: "RETURNING", returnArrivalTime: at(-140) },
    ] });
    await prisma.shipQueue.create({ data: ship });
    await prisma.researchQueue.create({ data: { ...research, status: "BUILDING" } });
    const building = { planetId: "home", buildingType: "STORAGE", targetLevel: 1, position: 0,
      costTitanium: 1, costSilicate: 0, costIsotope: 0, costFlux: 0, durationSec: 10, finishedAt: old };
    await prisma.buildingQueue.createMany({ data: [
      { ...building, status: "BUILDING" }, { ...building, status: "PENDING" },
      { ...building, status: "PENDING", finishedAt: at(60) }, { ...building, status: "COMPLETED" },
    ] });
    expect(await overdue(db, at(0))).toEqual({
      arrivals: { count: 2, oldestSeconds: 200 }, returns: { count: 1, oldestSeconds: 140 },
      ships: { count: 1, oldestSeconds: 140 }, research: { count: 1, oldestSeconds: 200 },
      buildings: { count: 2, oldestSeconds: 200 },
    });
    expect(await prisma.spaceObject.findUniqueOrThrow({ where: { id: "home" } })).toEqual(stock);
    expect(await prisma.buildingQueue.count({ where: { status: "COMPLETED" } })).toBe(1);
  } finally {
    await db.end();
  }
});
