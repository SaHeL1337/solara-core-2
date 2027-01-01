import { expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import game from "../../config/game.json";
import original from "../../config/buildings.json";
import {
  builtins,
  constructionQueue,
  current,
  development,
  live,
  materialize,
  mines,
  snapshot,
  validate,
} from "../../config/balance";
import { getBuildingConfig } from "../buildings/buildings.config.service";
import { planetProduction } from "../resources/production";
import { materials } from "../mining/rules";
import { type Scenario, parse } from "./scenarios";
import { curves } from "./curves";
import { simulate, allStyles } from "./simulate";
import { prisma } from "../../lib/prisma";

it("phases in isotope after level 10 without changing upgrade or ship values", () => {
  const previous = materialize(require("../../../balance/first-light-v13.json"));
  const before = curves(previous);
  const after = curves(live);
  expect(after.warnings).toEqual([]);
  const changed = ["TITANIUM_MINE", "SHIPYARD", "STORAGE", "GOVERNMENT_BUILDING", "TRADING_HUB"];
  for (const [type, rows] of Object.entries(after.buildings)) {
    for (const row of rows) {
      const old = before.buildings[type][row.level];
      const progress = Math.min(1, Math.max(0, (row.level - 10) / 10));
      const share = type === "TITANIUM_MINE" ? 0.125 : changed.includes(type) ? 0.2 : 0;
      const moved = Math.floor(old.cost.titanium * share * progress);
      expect(row.cost).toEqual({
        ...old.cost,
        titanium: old.cost.titanium - moved,
        isotope: old.cost.isotope + moved,
      });
      expect(row.cumulative).toBe(old.cumulative);
    }
  }
  expect(after.buildings.TITANIUM_MINE[24].cost).toMatchObject({
    titanium: 80355, silicate: 45917, isotope: 22958,
  });
  const deltas: Record<string, number> = {
    FIGHTER: 30, COLONY_SHIP: 5500, EXCAVATOR: 400, BATTLESHIP: 550, BULWARK: 300, DREADNOUGHT: 800,
  };
  for (const [type, ship] of Object.entries(previous.ships)) {
    const moved = deltas[type] ?? 0;
    const silicate = type === "COLONY_SHIP" ? 2000 : 0;
    expect(live.ships[type as keyof typeof live.ships]).toEqual({
      ...ship,
      cost: {
        ...ship.cost,
        titanium: ship.cost.titanium - moved + silicate,
        silicate: ship.cost.silicate - silicate,
        isotope: ship.cost.isotope + moved,
      },
    });
  }
});

it("upgrades the original First Light revision without changing existing settings", () => {
  const old = require("../../../balance/first-light.json");
  const preset = validate(old);
  expect(preset.values).toMatchObject(old.values);
  expect(preset.values.wildChance).toBe(development.values.wildChance);
  expect(preset.values["speed.MINER"]).toBe(development.values["speed.MINER"]);
  expect(validate(preset)).toEqual(preset);
  expect(() => validate({ ...old, values: { ...old.values, wildChance: 5 } })).toThrow();
});
it("grants one starter Flux and awards each waiting slot only once, keeping the v5 queue intact", () => {
  const legacy = require("../../../balance/first-light-v6.json");
  const v6 = materialize(validate(legacy));
  expect(v6.tech.QUEUE_1).toBeUndefined();
  expect(constructionQueue(["PRODUCTION_1"], v6)).toEqual({
    maxBuildQueue: 2,
    nextQueueResearch: "PLANNING",
  });
  expect(getBuildingConfig("STORAGE", 0, 1, v6.buildings).productionIncrease).toBe(50000);
  const values = {
    ...legacy.values,
    "start.flux": 0,
    queue: 2,
    "lab.PRODUCTION_1": 150,
  } as Record<string, number>;
  delete values.basicQueue;
  const v5 = materialize(validate({ ...current, values, base: "99a7a5adb0e2" }));
  expect(constructionQueue([], v5)).toEqual({ maxBuildQueue: 2, nextQueueResearch: "PLANNING" });
  expect(constructionQueue(["PRODUCTION_1"], v5)).toEqual(constructionQueue([], v5));
  expect(live.game.newPlayerSetup.flux).toBe(1);
  expect(constructionQueue([])).toEqual({ maxBuildQueue: 1, nextQueueResearch: "QUEUE_1" });
  expect(constructionQueue(["PRODUCTION_1", "PLANNING", "AUTO_BUILD"])).toEqual(
    constructionQueue([]),
  );
  expect(constructionQueue(["QUEUE_1", "QUEUE_1"])).toEqual({
    maxBuildQueue: 2,
    nextQueueResearch: "QUEUE_2",
  });
  expect(constructionQueue(["QUEUE_1", "QUEUE_2", "QUEUE_3"])).toEqual({
    maxBuildQueue: 4,
    nextQueueResearch: null,
  });
  const run = simulate(
    { preset: current, strategy: "Balanced", activity: "Active", playerClass: "Harvester" },
    1,
    42,
  );
  expect(run.milestones["First research"]).toBe(30);
  expect(run.milestones["First exchange"]).toBeGreaterThan(run.milestones["First research"]);
  expect(run.history[0].earned).toBe(0);
});
it("ramps opening build times back to the original curve and replays pre-research slots", () => {
  const values = { ...require("../../../balance/first-light-v4.json").values, queue: 3 };
  delete values.openingSeconds;
  delete values.queueResearch;
  const previous = materialize(validate({ ...current, values, base: "ea44bf162b53" }));
  expect(constructionQueue(["PLANNING", "AUTO_BUILD"], previous)).toEqual({
    maxBuildQueue: 3,
    nextQueueResearch: null,
  });
  const catalog = materialize(require("../../../balance/first-light-v10.json")).buildings;
  for (const [type, config] of Object.entries(catalog)) {
    let last = 0;
    for (let level = 1; level <= config.maxLevel; level++) {
      const seconds = getBuildingConfig(type, level - 1, level, catalog).buildTimeInSeconds;
      const originalTime = getBuildingConfig(
        type,
        level - 1,
        level,
        previous.buildings,
      ).buildTimeInSeconds;
      if (level <= 5) expect(seconds).toBe(Math.min(originalTime, [10, 20, 30, 45, 60][level - 1]));
      if (level >= 15) expect(seconds).toBe(originalTime);
      expect(seconds).toBeGreaterThan(last);
      expect(seconds).toBeLessThanOrEqual(originalTime);
      last = seconds;
    }
  }
});
it("retains the original equal material costs when importing v4 and validates mix limits", () => {
  const v4 = validate(require("../../../balance/first-light-v4.json"));
  const catalog = materialize(v4).buildings;
  for (const type of mines)
    expect(getBuildingConfig(type, 5, 6, catalog).cost).toMatchObject({
      titanium: 665,
      silicate: 665,
      isotope: 665,
    });
  expect(() => snapshot("Invalid mix", { "mix.STORAGE.titanium": -1 })).toThrow();
  expect(() =>
    snapshot("Overflow", {
      "mine.cost": 1000,
      "mine.costGrowth": 1.45,
      "mix.TITANIUM_MINE.titanium": 300,
    }),
  ).toThrow(/integer range/);
});

it("lowers the starting cap without shrinking the upgrades or changing v9 simulations", () => {
  const prior = validate(require("../../../balance/first-light-v9.json"));
  const v10 = validate(require("../../../balance/first-light-v10.json"));
  expect(v10.values).toEqual({ ...prior.values, baseStorage: 4500 });
  const old = curves(materialize(prior));
  const now = curves(live);
  expect(old.buildings.STORAGE[0].output).toBe(10000);
  expect(now.buildings.STORAGE[0].output).toBe(4500);
  expect(now.warnings).toEqual([]);
  expect(now.buildings.STORAGE.map(row => row.delta)).toEqual(old.buildings.STORAGE.map(row => row.delta));
  expect(live.rules.baseStorage - live.game.newPlayerSetup.titanium).toBe(580);
});

it("reduces only home materials and point values in v9 while keeping v8 replayable", () => {
  const v9 = validate(require("../../../balance/first-light-v9.json"));
  const prior = validate(require("../../../balance/first-light-v8.json"));
  expect(v9.values).toEqual({
    ...prior.values,
    "start.titanium": 3920,
    "start.silicate": 2800,
    "start.isotope": 1680,
    resourcesPerPoint: 1000,
  });
  const old = materialize(prior);
  expect(old.rules.resourcesPerPoint).toBe(100);
  expect(live.rules.resourcesPerPoint).toBe(1000);
  expect(materialize(v9).buildings).toEqual(old.buildings);
  for (const k of materials) {
    expect(live.game.newPlayerSetup[k]).toBe(old.game.newPlayerSetup[k] * 7 / 10);
  }
  const run = (scale: number) => simulate({
    preset: snapshot("Score", { ...current.values, resourcesPerPoint: scale }),
    strategy: "Balanced", activity: "Optimizer", playerClass: "Harvester",
  }, 2, 42).history.slice(-1)[0];
  const before = run(100), after = run(1000);
  for (const category of ["units", "buildings", "research"] as const) {
    expect(after[category]).toBe(Math.floor(before[category] / 10));
  }
});

it("funds an 8-Miner opening and keeps the next mine affordable without asteroid returns", () => {
  const start = live.game.newPlayerSetup;
  const levels = mines.map((type, i) => ({ type, level: [6, 5, 6][i] }));
  const { production } = planetProduction(levels, {
    playerClass: "Harvester",
    researchedNodes: [],
  });
  expect(production.titanium).toBeGreaterThan(production.silicate);
  expect(production.silicate).toBeGreaterThan(production.isotope);
  const infrastructure = ["SHIPYARD", "TRADING_HUB", "STORAGE"].map(
    (type) => getBuildingConfig(type, 0, 1).cost,
  );
  expect(start.buildings).toEqual({});
  expect(live.rules.startingCrew).toBe(live.rules.startingCapacity);
  const upgrades = levels.flatMap(({ type, level }) => {
    const first = getBuildingConfig(type, 0, 1);
    expect(first.production).toBe(0);
    expect(first.productionIncrease).toBe(getBuildingConfig(type, 1, 2).production);
    return Array.from({ length: level }, (_, i) => getBuildingConfig(type, i, i + 1).cost);
  });
  for (const k of materials) {
    const spent = [...infrastructure, ...upgrades].reduce((sum, cost) => sum + cost[k], 0);
    expect(spent + 8 * live.ships.MINER.cost[k]).toBeLessThanOrEqual(start[k]);
    expect(spent + 2 * live.ships.MINER.cost[k] + live.game.trading.fluxBaseRatio[k])
      .toBeLessThanOrEqual(start[k]);
  }
  const waits = levels.map(({ type, level }) => {
    const { cost } = getBuildingConfig(type, level, level + 1);
    return Math.max(...materials.map((k) => (60 * cost[k]) / production[k]));
  });
  expect(Math.min(...waits)).toBeLessThan(15);
  expect(Math.max(...waits)).toBeLessThan(20);
});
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
    expect(standard.values["start." + k] + a.produced[k] + a.mined[k]+a.raided[k]).toBe(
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
  for (const speed of [0, -1, 21, Infinity, NaN])
    expect(() => snapshot("Bad speed", { "speed.MINER": speed })).toThrow();
  const restored = snapshot("Slow transports", { "speed.COLONY_SHIP": 0.01333333333333333 });
  expect(materialize(restored).ships.COLONY_SHIP.distancePerSecond).toBe(1 / 75);
  expect(() => parse({ runs: [base, base, base], seed: 1, hours: 24 })).toThrow();
  expect(() => parse({ runs: [base], seed: 1, hours: 99999 })).toThrow();
});
it("restricts the simulator and version library to admins and only persists explicit saves", async () => {
  await request(app).get(url).expect(403);
  await request(app).get(url + "/regions").expect(403);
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
    const flightPreset = snapshot("Flights", {
      "speed.COLONY_SHIP": 12 / 900,
      "speed.BULWARK": 12 / 720,
      "speed.DREADNOUGHT": 12 / 840,
      "speed.MINER": 12 / 240.5,
    });
    const save = () =>
      request(app)
        .post(url + "/revisions")
        .send(flightPreset)
        .expect(201);
    const rows = await Promise.all([save(), save()]);
    expect(rows.map((r) => r.body.revision).sort()).toEqual([1, 2]);
    const saved = await request(app)
      .get(url + "/revisions/" + rows[0].body.id)
      .expect(200);
    expect(saved.body).toEqual(flightPreset);
    expect(await prisma.user.count()).toBe(0);
  } finally {
    game.gameAdmins.pop();
  }
}, 15000);
