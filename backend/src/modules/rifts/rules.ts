import { rules, ships } from "../../config/balance";

export const minute = 60000,
  hour = 60 * minute,
  stageLength = rules.riftStageHours * hour,
  life = rules.riftLifeHours * hour,
  peace = rules.riftPeaceHours * hour;
export const tiers = rules.riftTiers;
export const stage = (opened: number, at: number) =>
  Math.min(5, Math.max(1, 1 + Math.floor((at - opened) / stageLength)));
type Point = { x: number; y: number };
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const spec = (type: string) => ships[type as keyof typeof ships];
export const strength = (fleet: { type: string; count: number }[]) =>
  fleet.reduce((n, s) => n + Math.max(0, s.count) * (spec(s.type)?.offense ?? 0), 0);
export type Entry = {
  userId: string;
  work: number;
  strengthMinutes: number;
  minutes: number;
  combat?: number;
};
export const eligible = (c: Entry) =>
  c.work >= 0.01 - 1e-10 || (c.minutes >= 10 - 1e-8 && c.strengthMinutes >= 1800 - 1e-6);
export function prizes(entries: Entry[], pool: number, legacy = false) {
  const total = entries.reduce((s, c) => s + c.work, 0);
  if (!total) return [];
  const qualified = entries.filter(eligible).length;
  const shared = qualified ? pool * (legacy ? 0.2 : 0.1) : 0;
  const combat = entries.reduce((n, e) => n + (e.combat ?? 0), 0);
  const fighting = combat ? pool * 0.3 : 0;
  const payouts = entries
    .map((c) => {
      const exact =
        ((pool - shared - fighting) * c.work) / total +
        (combat ? (fighting * (c.combat ?? 0)) / combat : 0) +
        (eligible(c) ? shared / qualified : 0);
      return { ...c, reward: Math.floor(exact), fraction: exact - Math.floor(exact) };
    })
    .sort((a, b) => b.fraction - a.fraction || b.work - a.work || a.userId.localeCompare(b.userId));
  // Largest remainders conserve the exact integer pool, including ties.
  const left = pool - payouts.reduce((n, c) => n + c.reward, 0);
  for (let i = 0; i < left; i++) payouts[i].reward++;
  return payouts;
}

export function defensePower(ships: { type: string; count: number }[], level: number) {
  return (
    level * 300 +
    ships
      .filter((s) => s.count > 0 && spec(s.type)?.offense > 0)
      .reduce(
        (sum, s) =>
          sum + (s.count * (spec(s.type).defVsFighter + spec(s.type).defVsBattleship)) / 2,
        0,
      )
  );
}
