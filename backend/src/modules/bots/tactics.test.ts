import { expect, it } from "vitest";
import { raidLoot, resolveBattle } from "../combat/engine";
import { conquestForecast, occupationAt, siegeDamage } from "../conquest/progress";
import { total } from "../mining/rules";
import { estimateConquest, estimateRaid, units } from "./tactics";

const now = Date.UTC(2026, 8, 1, 12);
const stock = { titanium: 2000, silicate: 1000, isotope: 500 };

it("resolves each synced wave against only surviving defenders and remaining goods", () => {
  const waves = [
    { originId: "a", ships: { FIGHTER: 3 } },
    { originId: "b", ships: { FIGHTER: 45 } },
  ];
  const defense = units({ SENTINEL: 12 });
  const first = resolveBattle(units(waves[0].ships), defense, 3);
  const second = resolveBattle(units(waves[1].ships), units(first.defenderRemaining), 3);
  expect(first.attackerWon).toBe(false);
  expect(second.attackerWon).toBe(true);
  expect(estimateRaid(waves, defense, 3, stock, 20, now, false)).toMatchObject({
    loot: total(raidLoot(stock, second.cargo, 20)),
    losses: 48 - second.attackerRemaining.FIGHTER,
  });
  const open = estimateRaid(waves, [], 0, stock, 0, now, false);
  expect(open.loot).toBe(total(stock));
  expect(estimateRaid(waves, [], 0, stock, 20, now, false).loot).toBeLessThan(open.loot);
  expect(stock).toEqual({ titanium: 2000, silicate: 1000, isotope: 500 });
});

it("checks surviving occupation and the longer last stand before committing a Colony Ship", () => {
  expect(estimateConquest({}, [], 0, true, false, now)?.strength).toBe(0);
  const defense = units({ SENTINEL: 12 });
  expect(estimateConquest({}, defense, 0, true, false, now)).toBeUndefined();
  const escorts = { FIGHTER: 60 };
  const fight = resolveBattle(units(escorts), defense, 1);
  expect(fight.attackerWon).toBe(true);
  expect(fight.occupation).toBeLessThan(escorts.FIGHTER);
  expect(estimateConquest(escorts, defense, 1, false, false, now)?.strength).toBe(fight.occupation);
  expect(estimateConquest(escorts, defense, 1, false, true, now)).toBeUndefined();
  expect(estimateConquest({ FIGHTER: 15 }, defense, 0, false, false, now)).toBeUndefined();
});

it("projects defense carry until relief arrives without spending any real ships", () => {
  const occupiers = units({ BATTLESHIP: 30 });
  const points = {
    conquestPoints: 0,
    conquestPointsRequired: 100,
    lastTickAt: new Date(now),
    defenseCarry: 2,
  };
  const siege = {
    ...points,
    ...conquestForecast(points, 120, new Date(now), false, siegeDamage(1), occupiers),
  };
  const relief = occupationAt(siege, occupiers, +siege.nextTickAt + 1)!;
  expect(relief.ships).toEqual(units({ BATTLESHIP: 29 }));
  expect(relief.forecast(relief.ships).resolutionAt).toEqual(siege.resolutionAt);
  expect(occupationAt(siege, occupiers, +siege.resolutionAt)).toBeUndefined();
  expect(occupiers).toEqual(units({ BATTLESHIP: 30 }));
});
