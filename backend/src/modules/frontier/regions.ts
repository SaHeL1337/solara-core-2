export const regions = [
  { name: "Frontier", level: 0, ore: 1, cargo: 810, wreck: 1000, vein: 2400, flux: [1, 1] },
  { name: "Developing", level: 8, ore: 1.75, cargo: 1800, wreck: 2400, vein: 6000, flux: [1, 2] },
  { name: "Industrial", level: 15, ore: 3.5, cargo: 4000, wreck: 6000, vein: 15000, flux: [1, 3] },
  { name: "Prosperous", level: 22, ore: 7, cargo: 9000, wreck: 12500, vein: 34000, flux: [2, 5] },
  { name: "Core", level: 30, ore: 15, cargo: 20000, wreck: 25000, vein: 75000, flux: [3, 8] },
];
export function stageOf(score: number) {
  return regions.reduce((s, r, i) => (Math.round(score) >= r.level ? i : s), 0);
}
export function regionSummary(score: number) {
  const { name, ore } = regions[stageOf(score)];
  return { name, ore };
}

type Star = { id: string; x: number; y: number; development: number; sampledAt: Date | null };
type Settlement = { systemId: string; mines: number };
const radius = 100;
// Bin systems so a distant arm never participates in the local calculation.
export function regionalScores(stars: Star[], colonies: Settlement[], now: Date) {
  const sums = new Map<string, { sum: number; count: number }>();
  for (const { systemId, mines } of colonies) {
    const group = sums.get(systemId) ?? { sum: 0, count: 0 };
    group.sum += mines;
    group.count++;
    sums.set(systemId, group);
  }
  const cells = new Map<string, Star[]>();
  const key = (s: Star, dx = 0, dy = 0) =>
    [Math.floor(s.x / radius) + dx, Math.floor(s.y / radius) + dy].join("/");
  for (const s of stars)
    if (sums.has(s.id)) {
      const k = key(s);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k)!.push(s);
    }
  return stars.map((s) => {
    let weight = 0,
      sum = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        for (const other of cells.get(key(s, i, j)) ?? []) {
          const d = Math.hypot(s.x - other.x, s.y - other.y);
          if (d >= radius) continue;
          const w = (1 - d / radius) ** 2;
          const group = sums.get(other.id)!;
          weight += group.count * w;
          sum += group.sum * w;
        }
      }
    const target = sum / Math.max(1, weight);
    // One-day exponential time constant. A restart cannot apply a whole day's
    // change at once. New systems start at Frontier, even beside mature stars.
    const elapsed = s.sampledAt ? Math.min(3600000, Math.max(0, +now - +s.sampledAt)) : 0;
    const score = s.development + (target - s.development) * -Math.expm1(-elapsed / 86400000);
    return { id: s.id, score };
  });
}
