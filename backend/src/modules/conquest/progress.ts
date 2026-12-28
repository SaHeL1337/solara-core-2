import { gameConfig } from "../../config/balance";
import { spec } from "../rifts/rules";
const rules = gameConfig.conquest;
export const interval = rules.conquestTickIntervalMinutes;
export const minimum = rules.minimumPopulationForConquest;
export const siegeDamage = (level: number) => 10 * level;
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
export function volley(units: Unit[], damage: number) {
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
  return lost;
}
export function targets<T extends Unit>(units: T[]) {
  return units.sort(
    (a, b) =>
      (spec(a.type)?.cost.population ?? 0) - (spec(b.type)?.cost.population ?? 0) ||
      a.type.localeCompare(b.type),
  );
}
export function conquestForecast(
  c: { conquestPoints: number; conquestPointsRequired: number; lastTickAt: Date; lastStand?: boolean },
  population: number,
  now = new Date(),
  colonizing = false,
  damage = 0,
  ships: Unit[] = [],
) {
  const nextTickAt = new Date(+c.lastTickAt + interval * 60000);
  const goal = c.conquestPointsRequired;
  let points = c.conquestPoints,
    remaining = population,
    nextChange = 0,
    afterVolley = population,
    ticks = 0;
  const units = targets(ships.map(({ type, count }) => ({ type, count })));
  do {
    if (damage && !colonizing) {
      volley(units, damage);
      remaining = holdingPopulation([{ ships: units }]);
    }
    const delta = conquestChange(goal, remaining, interval, colonizing, c.lastStand);
    if (!ticks) {
      nextChange = delta;
      afterVolley = remaining;
    }
    points += delta;
    ticks++;
  } while (points >= -1e-8 && points < goal - 1e-8 && ticks < 100);
  const resolutionAt = new Date(Math.max(+now, +nextTickAt) + (ticks - 1) * interval * 60000);
  const failing = points < 0;
  return {
    progress: conquestPercent(c.conquestPoints, goal),
    totalHoldingPopulation: population,
    minimumPopulation: colonizing ? 0 : minimum,
    serverTime: now,
    nextTickAt,
    nextChange,
    resolutionAt,
    estimatedMinutesRemaining: failing ? -1 : Math.ceil((+resolutionAt - +now) / 60000),
    failing,
    afterVolley,
    colonizing,
    lastStand: c.lastStand,
    damage,
  };
}
