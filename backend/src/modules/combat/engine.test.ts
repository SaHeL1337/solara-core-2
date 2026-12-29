import { it, expect } from "vitest";
import request from "supertest";
import app from "../../app";
import { ships } from "../../config/balance";
import { getCalcAvailableShips } from "../ships/ships.config.service";
import { fireVolley, siegeDamage } from "../conquest/progress";
import { resolveBattle, raidLoot } from "./engine";
import { simulate } from "./simulation";

const wing = (type: string, count: number) => [{ type, count }];
const fighters = (n: number) => wing("FIGHTER", n);
const sentinels = (n: number) => wing("SENTINEL", n);
const raid = { mission: "ATTACK" as const, defenders: {}, shieldLevel: 0, defenseLevel: 0 };
it("gives Harvesters an answer to both light raiders and Commander heavy weapons", () => {
  const hulls = getCalcAvailableShips(20, [], "Harvester");
  expect(
    Object.entries(hulls)
      .filter(([, h]) => h.offense && h.meetsRequirements)
      .map(([k]) => k)
      .sort(),
  ).toEqual(["FIGHTER", "SENTINEL"]);
  const heavy = wing("BATTLESHIP", 30),
    light = fighters(120),
    home = sentinels(120),
    wall = wing("BULWARK", 40);
  expect(resolveBattle(light, home).attackerWon).toBe(true);
  expect(resolveBattle(light, home, 14).attackerWon).toBe(false);
  expect(resolveBattle(heavy, home).attackerWon).toBe(false);
  expect(resolveBattle(light, wall).attackerWon).toBe(false);
  expect(resolveBattle(heavy, wall).attackerWon).toBe(true);
  expect(resolveBattle(light, [], 20).occupation).toBe(120);
  expect(resolveBattle(light, wing("MINER", 10), 20).totalDefenderDefense).toBe(100);
  for (const ship of Object.values(ships))
    if (ship.offense && ship !== ships.FIGHTER)
      expect(ship.capacity / ship.cost.population).toBeLessThan(ships.FIGHTER.capacity);
});
it("adds combat power monotonically and never charges a token loss for every hull or ally", () => {
  const enemy = sentinels(94);
  let ratio = 0;
  for (let n = 0; n < 40; n++) {
    const current = resolveBattle([...fighters(80), ...wing("BATTLESHIP", n)], enemy);
    expect(current.attackerWon).toBe(true);
    expect(current.ratio).toBeGreaterThan(ratio);
    ratio = current.ratio;
  }
  const whole = resolveBattle(fighters(33), enemy);
  const split = resolveBattle(
    fighters(33),
    Array.from({ length: 94 }, () => sentinels(1)[0]),
  );
  expect(split.defenderRemaining).toEqual(whole.defenderRemaining);
  expect(split.defenderSurvivors.reduce((a, b) => a + b, 0)).toEqual(
    whole.defenderRemaining.SENTINEL,
  );
  const mixed = [
    ...fighters(500),
    ...sentinels(1),
    ...wing("BATTLESHIP", 1),
    ...wing("COLONY_SHIP", 1),
  ];
  expect(resolveBattle(mixed, fighters(1)).attackerSurvivors).toEqual([500, 1, 1, 1]);
  // 555 crew × (60 / 5190)^1.5 rounds to one casualty across the entire garrison.
  expect(resolveBattle(fighters(1), mixed).defenderSurvivors).toEqual([499, 1, 1, 1]);
});
it("preserves a winner in narrow victories, and neither fleet survives a tie", () => {
  expect(resolveBattle(fighters(50), sentinels(60))).toMatchObject({
    draw: true,
    cargo: 0,
    occupation: 0,
    attackerRemaining: {},
    defenderRemaining: {},
  });
  expect(resolveBattle(fighters(1), wing("SCANNER", 59))).toMatchObject({
    attackerWon: true,
    occupation: 1,
  });
  expect(resolveBattle(wing("COLONY_SHIP", 1), [])).toMatchObject({
    attackerWon: true,
    cargo: 0,
    occupation: 0,
  });
  expect(resolveBattle(wing("COLONY_SHIP", 1), fighters(1)).attackerWon).toBe(false);
});
it("forecasts shielded loot from the remaining stock and keeps idle civilians off raids", () => {
  const stock = { titanium: 1000, silicate: 500, isotope: 101 };
  expect(raidLoot(stock, 9999, 25)).toEqual({ titanium: 750, silicate: 375, isotope: 75 });
  expect(raidLoot(stock, 3, 25)).toEqual({ titanium: 2, silicate: 1, isotope: 0 });
  const wave = simulate({
    ...raid,
    waves: [{ FIGHTER: 100 }, { FIGHTER: 2 }],
    stock,
    shieldLevel: 25,
  });
  expect(wave.loot).toEqual({ titanium: 937, silicate: 468, isotope: 94 });
  expect(stock.titanium).toBe(1000);
  const pick = simulate({
    ...raid,
    suggest: true,
    available: { BATTLESHIP: 5, FIGHTER: 10, MINER: 200 },
    stock: { ...stock, titanium: 100 },
  });
  expect(pick).toMatchObject({ suggestion: { FIGHTER: 5 }, cargo: 750 });
});
it("projects the intervening volleys, respects reinforcement timing and drops overkill", () => {
  const now = new Date("2026-03-01T10:00:00Z");
  const siege = {
    ...raid,
    active: true,
    defenseLevel: 1,
    defenseCarry: 2,
    nextTickAt: "2026-03-01T10:01:00Z",
    flightSeconds: 70,
  };
  expect(
    simulate(
      {
        ...siege,
        mission: "HOLD",
        holding: { BATTLESHIP: 30 },
        waves: [{ FIGHTER: 10 }, { FIGHTER: 10 }],
      },
      now,
    ),
  ).toMatchObject({
    siege: { totalHoldingPopulation: 136, afterVolley: 134 },
    occupation: 20,
  });
  expect(
    simulate(
      { ...siege, mission: "SUPPORT", defenders: { BATTLESHIP: 30 }, ships: { FIGHTER: 100 } },
      now,
    ),
  ).toMatchObject({
    projectedDefenders: { BATTLESHIP: 29 },
    totalDefenderDefense: 1160,
  });
  expect(fireVolley(fighters(1), siegeDamage(20))).toEqual({ losses: 1, remainder: 0 });
});
it("never charges the same relief battle to waves arriving after a draw", () => {
  expect(
    simulate({
      ...raid,
      mission: "SUPPORT",
      active: true,
      waves: [{ FIGHTER: 10 }, { FIGHTER: 3 }],
      defenders: { FIGHTER: 60 },
    }),
  ).toMatchObject({
    draw: true,
    attackerRemaining: { FIGHTER: 3 },
    waves: [{ draw: true }, { skipped: true }],
  });
});
it("bounds manual calculator input and only uses supplied intelligence", async () => {
  const post = (body: unknown) =>
    request(app)
      .post("/api/fleet/simulate")
      .set("Authorization", "Bearer mock-token")
      .send(body as object);
  for (const invalid of [
    { ships: { FIGHTER: -1 } },
    { ships: { MINER: 10 } },
    { defenders: { constructor: 1 } },
    { defenseLevel: 21 },
    { shieldLevel: 26 },
    { waves: [] },
    { waves: [{ FIGHTER: 1.5 }] },
  ])
    await post({ ...raid, ...invalid }).expect(400);
  const res = await post({
    ...raid,
    ships: { FIGHTER: 50 },
    defenders: { SENTINEL: 60 },
    targetId: "not-a-real-target",
  }).expect(200);
  expect(res.body.data).toMatchObject({ draw: true, cargo: 0 });
});
