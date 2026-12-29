import { outpost, pirates, type Tier } from "./pirates";
import { regions } from "./regions";
import { split, type Ore } from "../mining/rules";

const tiers = Object.keys(pirates) as Tier[];
// Pairs of adjacent tiers share each weight. The final bucket is Citadel alone.
const developedWeights = [
  [35, 45, 20, 0, 0],
  [20, 30, 40, 10, 0],
  [15, 20, 30, 30, 5],
  [10, 15, 20, 40, 15],
];
// One starter slot is exempt from the regional mix. Preserve the opening
// local and regional rolls while the surrounding economy is still young.
export function rollOutpost(
  stage: number,
  slot: "starter" | "local" | "regional",
  roll: number,
): Tier {
  if (slot === "starter" || (stage === 0 && slot === "local"))
    return roll < 0.35 ? "scout" : "camp";
  if (stage === 0) return roll < 0.6 ? "hideout" : roll < 0.9 ? "stronghold" : "fortress";
  let n = 100 * roll;
  for (const [i, w] of developedWeights[stage - 1].entries()) {
    if (n < w) return tiers[Math.min(2 * i + Number(n >= w / 2), tiers.length - 1)];
    n -= w;
  }
  return "citadel";
}

export function growth(name: string, stage: number, starter: boolean) {
  const index = tiers.findIndex((t) => pirates[t].name === name);
  const ceiling = starter ? 1 : [4, 5, 7, 8, 8][stage];
  if (index < 0 || index >= ceiling) return;
  return { tier: tiers[index + 1], seconds: (index < 2 ? 18 : index < 4 ? 25 : 35) * 60 };
}

export function spawn(stage: number, slot: "starter" | "local" | "regional", random: () => number) {
  const tier = rollOutpost(stage, slot, random());
  const rise = growth(pirates[tier].name, stage, slot === "starter");
  const seconds = Math.round(
    60 *
      (tier === "scout" || tier === "camp"
        ? 22 + random() * 13
        : tier === "hideout"
          ? 36 + random() * 12
          : 55 + random() * 20),
  );
  return { tier, rise, seconds };
}

export function reinforced(site: {
  name: string;
  regionStage: number;
  reinforceAt: Date | null;
  siteSlot: string | null;
}) {
  if (!site.reinforceAt) return;
  const next = growth(site.name, site.regionStage, site.siteSlot?.endsWith("/LOCAL/0") ?? false);
  return next && outpost(next.tier);
}

function stock(n: number, weights: number[]): Ore {
  const [titanium, silicate, isotope] = split(n, weights);
  return { titanium, silicate, isotope };
}
export function surveyFind(stage: number, random: () => number) {
  const roll = random(),
    r = regions[stage];
  if (roll < 0.2)
    return {
      kind: "flux" as const,
      flux: r.flux[0] + Math.floor(random() * (r.flux[1] - r.flux[0] + 1)),
    };
  if (roll < 0.4)
    return {
      kind: "raid" as const,
      tier: (["camp", "hideout", "fortress", "base", "station"] as Tier[])[stage],
    };
  if (roll < 0.6)
    return {
      kind: "WRECK" as const,
      name: "Derelict freighter",
      stock: stock(r.wreck, [44, 29, 27]),
    };
  if (roll < 0.8)
    return { kind: "CACHE" as const, name: "Lost cargo", stock: stock(r.cargo, [18, 27, 36]) };
  return { kind: "VEIN" as const, name: "Rich deposit", stock: stock(r.vein, [115, 81, 44]) };
}
export function followUp(stage: number, roll: number) {
  if (roll < 0.25)
    return {
      kind: "CACHE" as const,
      stock: stock([1200, 2700, 6000, 13500, 30000][stage], [24, 32, 64]),
    };
  const base = [1, 2, 3, 4, 6][stage];
  return { kind: "raid" as const, tier: tiers[base + (roll < 0.55 ? 0 : roll < 0.9 ? 1 : 2)] };
}
