import { expect, it } from "vitest";
import { conquestForecast, occupationAt } from "../conquest/progress";
import { fighterRaid } from "../scans/raid";
import { estimateRaid } from "../bots/tactics";
import { advanceSiege, isNight } from "./night";
import { simulate, validPlan } from "./simulation";

const at = (hours: number, minutes = 0) => Date.UTC(2027, 0, 1, hours, minutes);
const minute = 60000;
const stock = { titanium: 150, silicate: 0, isotope: 0 };
const raid = {
  mission: "ATTACK" as const,
  stock,
  defenders: { SENTINEL: 60 },
  defenseLevel: 0,
  shieldLevel: 0,
  ships: { FIGHTER: 80 },
};

it("switches at exactly 22 and 08 UTC, including waves that straddle dusk", () => {
  expect([at(22) - 1, at(22), at(24), at(32) - 1, at(32)].map(isNight)).toEqual([
    false,
    true,
    true,
    true,
    false,
  ]);
  const plan = {
    ...raid,
    flightSeconds: 60,
    waves: [raid.ships, raid.ships],
    waveSeconds: [59, 60],
  };
  expect(validPlan(plan)).toBe(true);
  expect(validPlan({ ...plan, waveSeconds: [60] })).toBe(false);
  expect(simulate(plan, new Date(at(21, 59)))).toMatchObject({
    waves: [{ nightDefense: false }, { nightDefense: true }],
  });
  const result = (launch: number) => simulate({ ...raid, flightSeconds: 60 }, new Date(launch));
  expect(result(at(21, 59))).toMatchObject({ attackerWon: false, nightDefense: true });
  expect(result(at(7, 59))).toMatchObject({ attackerWon: true, nightDefense: false });
  expect(simulate({ ...raid, practiceHour: 12 }, new Date(at(23))).nightDefense).toBe(false);
  expect(simulate({ ...raid, practiceHour: 22 }, new Date(at(12))).nightDefense).toBe(true);
  expect(validPlan({ ...raid, practiceHour: 21 })).toBe(false);
});

it("doubles fortified ships and civilians, never occupiers, pirates or unowned worlds", () => {
  const night = new Date(at(23));
  const plan = { ...raid, defenseLevel: 20, defenders: { SENTINEL: 60, MINER: 5 } };
  expect(simulate(plan, night).ratio).toBeCloseTo(simulate(plan, new Date(at(12))).ratio / 2);
  expect(simulate({ ...plan, mission: "CONQUER" }, night).nightDefense).toBe(true);
  for (const extra of [
    { mission: "SUPPORT" as const, active: true },
    { pirate: true },
    { neutral: true },
  ])
    expect(simulate({ ...plan, ...extra }, night).nightDefense).toBe(false);
});

it("prices the suggested formation's own travel time for scans, dispatch and bots", () => {
  const launch = new Date(at(21, 52));
  const home = [{ type: "SENTINEL", count: 60 }];
  const scan = fighterRaid(
    { resources: stock, shipsOnPlanet: home, shipsAway: [], buildings: [] },
    false,
    500,
    480,
    launch,
    launch,
  );
  const preview = simulate(
    { ...raid, suggest: true, distance: 12, available: { FIGHTER: 700 } },
    launch,
  );
  expect(preview).toMatchObject({ nightDefense: true, suggestion: { FIGHTER: scan.needed } });
  expect(scan.needed).toBeGreaterThan(100);
  const attack = [{ originId: "home", ships: raid.ships }];
  expect(estimateRaid(attack, home, 0, stock, 0, at(22), false).losses).toBe(80);
  expect(estimateRaid(attack, home, 0, stock, 0, at(22), true).losses).toBeLessThan(80);
});

it("retains partial intervals and projects no night volleys or decay", () => {
  expect(advanceSiege(at(21, 55), 5 * minute)).toBe(at(32));
  expect(advanceSiege(at(21, 58), 5 * minute)).toBe(at(32, 3));
  expect(advanceSiege(at(22), 5 * minute)).toBe(at(32, 5));
  expect(advanceSiege(at(23), 5 * minute, true)).toBe(at(23, 5));
  const c = { conquestPoints: 0, conquestPointsRequired: 100, lastTickAt: new Date(at(21, 58)) };
  const known = [{ type: "FIGHTER", count: 200 }];
  const forecast = conquestForecast(c, 200, new Date(at(23)), false, 2, known);
  expect(forecast).toMatchObject({
    paused: true,
    nextTickAt: new Date(at(32, 3)),
    resolutionAt: new Date(at(32, 28)),
  });
  const siege = { ...c, ...forecast };
  expect(occupationAt(siege, known, at(31))?.ships).toEqual(known);
  expect(occupationAt(siege, known, at(32, 4))?.ships[0].count).toBe(198);
  expect(conquestForecast(c, 0, new Date(at(23))).resolutionAt).toEqual(new Date(at(32, 3)));
});
