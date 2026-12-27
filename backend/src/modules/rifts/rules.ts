import ships from "../../config/ships.json";

export const minute = 60000,
  hour = 60 * minute,
  stageLength = 12 * hour,
  life = 96 * hour,
  peace = 48 * hour,
  shield = 7 * 24 * hour;
export const tiers = [
  { name: "Unstable", radius: 0, cost: 18000, pool: 25, wave: 0, interval: 0 },
  { name: "Awakening", radius: 36, cost: 72000, pool: 75, wave: 0, interval: 0 },
  { name: "Hostile", radius: 36, cost: 324000, pool: 200, wave: 600, interval: 6 },
  { name: "Invasion", radius: 48, cost: 1440000, pool: 500, wave: 2400, interval: 4 },
  { name: "Cataclysm", radius: 60, cost: 5400000, pool: 1500, wave: 9000, interval: 2 },
];
export const stage = (opened: number, at: number) =>
  Math.min(5, Math.max(1, 1 + Math.floor((at - opened) / stageLength)));
type Point = { x: number; y: number };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const spec = (type: string) => ships[type as keyof typeof ships];
export const strength = (fleet: { type: string; count: number }[]) =>
  fleet.reduce((n, s) => n + Math.max(0, s.count) * (spec(s.type)?.offense ?? 0), 0);
export const shielded = (joined: Date, now: Date) => joined.getTime() + shield > now.getTime();
// Ten minutes at full strength leaves time for allies to arrive.
export const rate = (power: number, tier: number) => Math.min(0.1, power / tiers[tier - 1].cost);
export function finishTime(opened: number, now: number, progress: number, power: number) {
  if (!power) return null;
  let t = now;
  while (t < opened + life) {
    const level = stage(opened, t);
    const end = opened + (level === 5 ? life : level * stageLength);
    const perMinute = rate(power, level);
    const needed = ((1 - progress) * minute) / perMinute;
    if (t + needed <= end) return new Date(t + needed);
    progress += (perMinute * (end - t)) / minute;
    t = end;
  }
  return null;
}
type Entry = { userId: string; work: number; strengthMinutes: number; minutes: number };
export const eligible = (c: Entry) =>
  c.work >= 0.01 - 1e-10 || (c.minutes >= 10 - 1e-8 && c.strengthMinutes >= 1800 - 1e-6);
export function prizes(entries: Entry[], pool: number) {
  const total = entries.reduce((s, c) => s + c.work, 0);
  if (!total) return [];
  const qualified = entries.filter(eligible).length;
  const shared = qualified ? pool * 0.2 : 0;
  const payouts = entries
    .map((c) => {
      const exact = ((pool - shared) * c.work) / total + (eligible(c) ? shared / qualified : 0);
      return { ...c, reward: Math.floor(exact), fraction: exact - Math.floor(exact) };
    })
    .sort((a, b) => b.fraction - a.fraction || b.work - a.work || a.userId.localeCompare(b.userId));
  // Largest remainders conserve the exact integer pool, including ties.
  const left = pool - payouts.reduce((n, c) => n + c.reward, 0);
  for (let i = 0; i < left; i++) payouts[i].reward++;
  return payouts;
}

export type Station = { userId: string; arrivalTime: Date; ships: { type: string; count: number }[] };
export function integrate(
  opened: number,
  from: number,
  until: number,
  fleets: Station[],
  previous: Entry[],
) {
  const entries = new Map(previous.map((c) => [c.userId, { ...c }]));
  let progress = previous.reduce((s, c) => s + c.work, 0);
  const arrivals = fleets
    .map((f) => ({ time: f.arrivalTime.getTime(), userId: f.userId, power: strength(f.ships) }))
    .filter((f) => f.power > 0)
    .sort((a, b) => a.time - b.time);
  const forces = new Map<string, number>();
  let i = 0,
    t = from,
    power = 0;
  // Integrate at arrival and threat boundaries so a late arrival earns no earlier credit.
  while (t < until && progress < 1) {
    while (i < arrivals.length && arrivals[i].time <= t) {
      const f = arrivals[i++];
      forces.set(f.userId, (forces.get(f.userId) ?? 0) + f.power);
      power += f.power;
    }
    const level = stage(opened, t);
    const end = Math.min(
      until,
      arrivals[i]?.time ?? Infinity,
      level === 5 ? Infinity : opened + level * stageLength,
    );
    if (power > 0) {
      const speed = rate(power, level);
      const elapsed = Math.min((end - t) / minute, (1 - progress) / speed);
      for (const [userId, p] of forces) {
        const entry = entries.get(userId) ?? { userId, work: 0, minutes: 0, strengthMinutes: 0 };
        entry.work += (elapsed * speed * p) / power;
        entry.minutes += elapsed;
        entry.strengthMinutes += elapsed * p;
        entries.set(userId, entry);
      }
      progress += elapsed * speed;
      if (progress >= 1 - 1e-10) return { entries: [...entries.values()], closed: t + elapsed * minute };
    }
    t = end;
  }
  return { entries: [...entries.values()], closed: null };
}
export function defensePower(ships: { type: string; count: number }[], level: number) {
  return (
    level * 300 +
    ships
      .filter((s) => s.count > 0 && spec(s.type)?.offense > 0)
      .reduce(
        (sum, s) => sum + (s.count * (spec(s.type).defVsFighter + spec(s.type).defVsBattleship)) / 2,
        0,
      )
  );
}
