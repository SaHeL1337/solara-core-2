import { advanceSiege, isNight } from "../combat/night";
import { gameConfig } from "../../config/balance";
import { spec } from "../rifts/rules";
const rules = gameConfig.conquest;
export const interval = rules.conquestTickIntervalMinutes;
export const nextSiegeTick = (last: Date, colonizing: boolean) =>
  advanceSiege(+last, interval * 60000, colonizing);
export const minimum = rules.minimumPopulationForConquest;
// Gentle opening and the original 200 strength per shot at the cap.
export const siegeDamage = (level: number) => Math.round(1.5 * level + 0.425 * level ** 2);
type Unit = { type: string; count: number };
export function holdingPopulation(fleets: { ships: Unit[] }[]) {
  return fleets.reduce(
    (n, f) =>
      n +
      f.ships.reduce(
        (sum, s) => sum + (spec(s.type)?.offense > 0 ? spec(s.type).cost.population * s.count : 0),
        0,
      ),
    0,
  );
}
export function conquestChange(
  goal: number,
  pop: number,
  minutes: number,
  colonizing = false,
  lastStand = false,
) {
  if (colonizing) return goal;
  if (pop < minimum) return (-goal * rules.conquestDecayPercent) / 100;
  const duration = pop >= 100 ? 30 : pop >= 50 ? 60 : pop >= 25 ? 90 : 120;
  return (goal * minutes) / (duration * (lastStand ? 2 : 1));
}
export function conquestPercent(points: number, goal: number) {
  return goal > 0 ? Math.min(99, Math.floor((points * 100) / goal)) : 0;
}
// Apply the same volley to a forecast copy and to the actual occupation.
export function fireVolley(units: Unit[], damage: number) {
  let lost = 0;
  for (const unit of units) {
    const cost = spec(unit.type)?.cost.population;
    if (!cost || !spec(unit.type).offense) continue;
    const hits = Math.min(unit.count, Math.floor(damage / cost));
    unit.count -= hits;
    lost += hits;
    damage -= hits * cost;
    if (!damage) break;
  }
  return {
    losses: lost,
    remainder: units.some((s) => s.count > 0 && spec(s.type)?.offense) ? damage : 0,
  };
}
export function targets<T extends Unit>(units: T[]) {
  return units.sort(
    (a, b) =>
      (spec(a.type)?.cost.population ?? 0) - (spec(b.type)?.cost.population ?? 0) ||
      a.type.localeCompare(b.type),
  );
}
export function conquestForecast(
  c: {
    conquestPoints: number;
    conquestPointsRequired: number;
    lastTickAt: Date;
    nextTickAt?: Date;
    lastStand?: boolean;
    defenseCarry?: number;
  },
  population: number,
  now = new Date(),
  colonizing = false,
  damage = 0,
  ships: Unit[] = [],
) {
  const due = c.nextTickAt ? +c.nextTickAt : nextSiegeTick(c.lastTickAt, colonizing);
  const paused = !colonizing && isNight(+now);
  const nextTickAt = new Date(paused ? Math.max(due, advanceSiege(+now, 0)) : due);
  const goal = c.conquestPointsRequired;
  let carry = c.defenseCarry ?? 0;
  let points = c.conquestPoints,
    remaining = population,
    nextChange = 0,
    afterVolley = population,
    ticks = 0;
  const units = targets(ships.map(({ type, count }) => ({ type, count })));
  do {
    if (damage && !colonizing) {
      carry = fireVolley(units, damage + carry).remainder;
      remaining = holdingPopulation([{ ships: units }]);
    }
    const delta = conquestChange(goal, remaining, interval, colonizing, c.lastStand);
    if (!ticks) {
      nextChange = delta;
      afterVolley = remaining;
    }
    points += delta;
    if (Math.abs(points) < 1e-8) points = 0;
    ticks++;
  } while (points >= -1e-8 && points < goal - 1e-8 && ticks < 100);
  const resolutionAt = new Date(
    Math.max(+now, advanceSiege(+nextTickAt, (ticks - 1) * interval * 60000, colonizing)),
  );
  const failing = points < 0;
  return {
    progress: conquestPercent(c.conquestPoints, goal),
    totalHoldingPopulation: population,
    minimumPopulation: colonizing ? 0 : minimum,
    serverTime: now,
    nextTickAt,
    paused,
    nextChange,
    resolutionAt,
    estimatedMinutesRemaining: failing ? -1 : Math.ceil((+resolutionAt - +now) / 60000),
    failing,
    afterVolley,
    colonizing,
    lastStand: c.lastStand,
    defenseCarry: c.defenseCarry ?? 0,
    damage,
  };
}

// Project publicly scheduled defense volleys before reinforcements or relief
// can arrive. Never mutate the snapshot used to compare other formations.
export function occupationAt(
  siege: {
    resolutionAt: Date;
    conquestPoints: number;
    nextTickAt: Date;
    serverTime: Date;
    colonizing?: boolean;
    defenseCarry?: number;
    conquestPointsRequired: number;
    damage: number;
    lastStand?: boolean;
  },
  known: Unit[],
  eta: number,
) {
  if (eta >= +siege.resolutionAt) return;
  const ships = targets(known.map((s) => ({ ...s })));
  let points = siege.conquestPoints;
  let next = Math.max(+siege.nextTickAt, +siege.serverTime);
  let carry = siege.defenseCarry ?? 0;
  const goal = siege.conquestPointsRequired;
  while (next < eta) {
    carry = fireVolley(ships, siege.damage + carry).remainder;
    points += conquestChange(
      goal,
      holdingPopulation([{ ships }]),
      interval,
      siege.colonizing,
      siege.lastStand,
    );
    if (Math.abs(points) < 1e-8) points = 0;
    if (points < -1e-8 || points >= goal - 1e-8) return;
    next = advanceSiege(next, interval * 60000, siege.colonizing);
  }
  const forecast = (army: Unit[]) =>
    conquestForecast(
      {
        conquestPoints: points,
        conquestPointsRequired: goal,
        lastTickAt: siege.serverTime,
        nextTickAt: new Date(next),
        lastStand: siege.lastStand,
        defenseCarry: carry,
      },
      holdingPopulation([{ ships: army }]),
      new Date(eta),
      siege.colonizing,
      siege.damage,
      army,
    );
  return {
    ships,
    forecast,
    conquestPoints: points,
    defenseCarry: carry,
    nextTickAt: new Date(next),
  };
}
