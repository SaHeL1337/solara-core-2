import { expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import game from "../../config/game.json";
import original from "../../config/buildings.json";
import { builtins, development, live, materialize, snapshot, validate } from "../../config/balance";
import { getBuildingConfig } from "../buildings/buildings.config.service";
import { materials } from "../mining/rules";
import { type Scenario, parse } from "./scenarios";
import { simulate, allStyles } from "./simulate";
import { prisma } from "../../lib/prisma";

const standard = builtins[1];
const base: Scenario = {
  strategy: "Balanced",
  activity: "Optimizer",
  playerClass: "Harvester",
  preset: standard,
};
const url = "/api/admin/balance";
it("reproduces development rules, including existing free ships, without mutating live formulas", () => {
  const before = structuredClone(live);
  expect(materialize(development).buildings).toEqual(original);
  const a = simulate({ ...base, preset: development }, 1, 123);
  expect(a.table.buildings.TITANIUM_MINE[20].cost).toEqual(
    getBuildingConfig("TITANIUM_MINE", 20, 20, original).cost,
  );
  expect(a.milestones["First Fighter"]).toBe(0);
  expect(a.milestones["Expansion ready"]).toBe(0);
  expect(a.table.warnings.join(" ")).toMatch(/crew/);
  simulate(base, 6, 123);
  expect(live).toEqual(before);
});
it("replays the same seed across time horizons and conserves resources", () => {
  const a = simulate(base, 72, 17),
    b = simulate(base, 72, 17);
  expect(a).toEqual(b);
  expect(simulate(base, 24, 17).history.slice(-1)[0]).toEqual(
    a.history.find((row) => row.t === 86400),
  );
  expect(simulate(base, 72, 18).mined).not.toEqual(a.mined);
  expect(a.returns).toBeGreaterThan(0);
  const last = a.history.slice(-1)[0]!;
  for (const k of materials) {
    expect(standard.values["start." + k] + a.produced[k] + a.mined[k]).toBe(
      last[k] + a.wasted[k] + a.spent[k],
    );
    expect(last[k]).toBeGreaterThanOrEqual(0);
  }
  expect(last.flux + last.spentFlux).toBe(a.foundFlux + a.traded);
  expect(last.points).toBe(last.buildings + last.units + last.research);
  expect(a.history.every((p) => p.free >= 0 && p.free <= p.capacity)).toBe(true);
});
it("advances overnight orders without giving casual players continuous sessions", () => {
  const a = simulate({ ...base, activity: "Casual" }, 72, 42);
  expect(a.idle.offline).toBeGreaterThan(0);
  expect(a.milestones.Shipyard).toBeGreaterThan(0);
  const b = simulate({ ...base, strategy: "Miner" }, 2160, 42);
  expect(b.events).toBeLessThan(100000);
  expect(b.idle.offline).toBe(0);
  expect(b.fleet.MINER).toBeGreaterThan(a.fleet.MINER);
  expect(b.history.slice(-1)[0]?.t).toBe(90 * 86400);
});
it("compares all play styles against an identical starting state", () => {
  const matrix = allStyles(base, 24, 16);
  expect(matrix).toHaveLength(24);
  const row = matrix.find(
    (row) => row.activity === base.activity && row.strategy === base.strategy,
  );
  expect(row?.last).toEqual(simulate(base, 24, 16).history.slice(-1)[0]);
});
it("reports impossible curves and cannot generate money or jobs from an empty start", () => {
  const preset = snapshot("Stranded", {
    ...standard.values,
    "start.TITANIUM_MINE": 0,
    "start.titanium": 0,
    "mine.costGrowth": 1.5,
    storageScale: 0.1,
  });
  const a = simulate({ ...base, preset }, 72, 49);
  expect(a.table.warnings.join(" ")).toMatch(/No titanium/);
  expect(a.table.warnings.join(" ")).toMatch(/storage limit/);
  expect(a.idle.titanium).toBe(72 * 3600);
  expect(a.milestones["First upgrade"]).toBeUndefined();
});
it("requires complete, bounded numeric settings and supported simulation inputs", () => {
  expect(() => validate({ ...standard, base: "old" })).toThrow();
  expect(() =>
    validate({ ...standard, values: { ...standard.values, buildSpeed: "2" } }),
  ).toThrow();
  expect(() => snapshot("Bad", { queue: 0 })).toThrow();
  expect(() => parse({ runs: [base, base, base], seed: 1, hours: 24 })).toThrow();
  expect(() => parse({ runs: [base], seed: 1, hours: 99999 })).toThrow();
});
it("restricts the simulator and version library to admins and only persists explicit saves", async () => {
  await request(app).get(url).expect(403);
  await request(app)
    .post(url + "/run")
    .send({})
    .expect(403);
  await request(app)
    .post(url + "/revisions")
    .send(standard)
    .expect(403);
  game.gameAdmins.push("test-user-buildings");
  try {
    const lib = await request(app).get(url).expect(200);
    expect(lib.text).not.toContain("gameAdmins");
    await request(app)
      .post(url + "/validate")
      .send({})
      .expect(400);
    const { body } = await request(app)
      .post(url + "/run")
      .send({ runs: [base], seed: 10, hours: 1 })
      .expect(200);
    expect(body[0].history.slice(-1)[0].t).toBe(3600);
    expect(await prisma.balanceRevision.count()).toBe(0);
    const save = () =>
      request(app)
        .post(url + "/revisions")
        .send(standard)
        .expect(201);
    const rows = await Promise.all([save(), save()]);
    expect(rows.map((r) => r.body.revision).sort()).toEqual([1, 2]);
    const saved = await request(app)
      .get(url + "/revisions/" + rows[0].body.id)
      .expect(200);
    expect(saved.body).toEqual(standard);
    expect(await prisma.user.count()).toBe(0);
  } finally {
    game.gameAdmins.pop();
  }
}, 15000);
