import { live, rules as defaults } from "../../config/balance";
import { regions } from "../frontier/regions";
export const materials = ["titanium", "silicate", "isotope"] as const;
export type Ore = Record<(typeof materials)[number], number>;
export const total = (s: Ore) => s.titanium + s.silicate + s.isotope;
export const empty = (): Ore => ({ titanium: 0, silicate: 0, isotope: 0 });
export const minute = 60000;
export const recoveryMs = 20000;
export const tiers = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Regional"];
export const compositions = ["Metallic", "Crystalline", "Radioactive", "Mixed", "Ancient"];
export function settledSlots(random: () => number, average: number, owners = 1) {
  // One stable chance of an extra field per system. Integer presets consume
  // no random numbers, preserving previous simulations exactly.
  const fraction = average % 1;
  const bonus = fraction > 0 && random() < fraction ? 1 : 0;
  return Math.min(6, Math.floor(average) + bonus + owners - 1);
}
// Five independent opportunities per wild system. The live map uses a stable
// star seed so restarting or polling more often cannot create more deposits.
export function wildSlots(random: () => number, chance: number) {
  let count = 0;
  for (let i = 0; i < 5; i++) if (random() * 100 < chance) count++;
  return count;
}
export function deposit(random = Math.random, belt = false, rules = defaults, stage = 0) {
  const roll = random() * 100;
  const odds = rules.rareScale / 100;
  const rarity = belt
    ? 5
    : roll < 100 - 40 * odds
      ? 0
      : roll < 100 - 15 * odds
        ? 1
        : roll < 100 - 5 * odds
          ? 2
          : roll < 100 - odds
            ? 3
            : 4;
  const pick = belt ? 1 : random();
  const kind =
    belt || (rarity >= 2 && pick >= 0.8)
      ? 4
      : pick < 0.3
        ? 0
        : pick < 0.58
          ? 1
          : pick < 0.7
            ? 2
            : 3;
  const composition = compositions[kind];
  // Split the Common interval itself so changing development in a seeded
  // comparison doesn't also change every later rarity and composition roll.
  const small = rarity === 0 && roll < (100 - 40 * odds) / 10;
  const scale = small ? 1 : regions[stage].ore;
  const size = Math.min(
    2147483647,
    Math.round(
      (rules.fieldMinimum + Math.floor(random() * rules.fieldSpread)) *
        [1, 2, 4, 8, 20, rules.beltSize][rarity] *
        (kind === 4 && !belt ? 2 : 1) *
        scale,
    ),
  );
  const weights = materials.map(
    (_, i) => (i === kind ? 7 : kind === 3 && i === 2 ? 1 : kind >= 3 ? 3 : 1) + random() * 2,
  );
  const [titanium, silicate, isotope] = split(size, weights);
  return {
    name: belt ? "Massive Asteroid Belt" : composition + " Asteroid",
    titanium,
    silicate,
    isotope,
    composition,
    rarity,
    initial: size,
    reserve: Math.floor(size / 10),
  };
}
export function idleExpiry(now: Date, random = Math.random) {
  return new Date(+now + (30 + random() * 30) * minute);
}
export function collapseThreshold(field: { rarity: number; initial: number; reserve: number }) {
  return field.rarity < 5 ? Math.min(2500, (field.initial - field.reserve) * 0.05) : 0;
}
export function nearlyEmpty(
  field: { rarity: number; initial: number; reserve: number },
  stock: Ore,
) {
  return total(stock) - field.reserve < collapseThreshold(field);
}
export function delay(grade: number, random = Math.random, rules = defaults) {
  if (grade === 5) return rules.beltRest * minute;
  const [min, max] = [
    [5, 10],
    [10, 20],
    [20, 40],
    [60, 120],
    [90, 150],
  ][grade];
  return Math.round((min + random() * (max - min)) * minute * rules.respawnScale);
}
export function equipment(tech: string[], playerClass?: string | null, balance = live) {
  const { ships, rules } = balance;
  const speed =
    (tech.includes("EXCAVATION") ? rules.excavation : 1) *
    (playerClass === "Harvester" ? rules.harvesterMining : 1);
  const capacity = tech.includes("COMPRESSION") ? rules.compression : 1;
  return {
    MINER: {
      rate: Math.round(rules.minerRate * speed),
      capacity: Math.round(
        ships.MINER.capacity * capacity * (tech.includes("CARGO_RACKS") ? 1.1 : 1),
      ),
      speed: ships.MINER.distancePerSecond,
    },
    EXCAVATOR: {
      rate: Math.round(rules.excavatorRate * speed),
      capacity: ships.EXCAVATOR.capacity * capacity,
      speed: ships.EXCAVATOR.distancePerSecond,
    },
  };
}
// Half-ore units keep Analysis and regional belts exact across split fleets.
const steps = [5000, 10000, 20000, 30000];
export function analyze(stage: number, points: number, added = 0) {
  points += added;
  let flux = 0;
  while (stage < steps.length - 1 && points >= steps[stage]) {
    points -= steps[stage++];
    flux++;
  }
  const target = steps[stage];
  flux += Math.floor(points / target);
  return { stage, points: points % target, target, flux };
}

export function discovery(
  progress: number,
  ore: number,
  weight: number,
  random = Math.random,
  threshold = defaults.discoveryThreshold,
) {
  // Fixed thresholds shared across all of a commander's fleets prevent extra rolls from splitting.
  let points = progress + ore * weight,
    flux = 0;
  while (points >= threshold) {
    points -= threshold;
    const r = random();
    if (r < 0.002) flux += 15 + Math.floor(random() * 11);
    else if (r < 0.02) flux += 5 + Math.floor(random() * 6);
    else if (r < 0.14) flux += 1 + Math.floor(random() * 3);
  }
  return { points, flux };
}
// Largest remainders conserve whole units across both miners and materials.
export function split(amount: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0);
  const parts = weights.map((w) => (amount * w) / sum);
  const out = parts.map(Math.floor);
  const order = parts.map((n, i) => ({ i, f: n - out[i] })).sort((a, b) => b.f - a.f);
  const left = amount - out.reduce((a, b) => a + b, 0);
  for (let i = 0; i < left; i++) out[order[i].i]++;
  return out;
}
export function take(stock: Ore, n: number) {
  const result = empty();
  const parts = split(
    Math.min(n, total(stock)),
    materials.map((k) => stock[k]),
  );
  materials.forEach((k, i) => {
    stock[k] -= parts[i];
    result[k] = parts[i];
  });
  return result;
}
export type Rig = {
  arrivalTime: Date;
  miningRate: number;
  cargoLimit: number;
  load: Ore;
  recovery: boolean;
};
// Use cumulative entitlement, including fractional seconds, so worker cadence cannot alter yield.
type Commitment = { rate: number; start: number; room: number; carry: number };
export function oreDemand(d: Commitment, time: number) {
  const earned = Math.floor(((time - d.start) * d.rate + d.carry) / minute);
  return Math.min(d.room, Math.max(0, earned));
}
function demand(r: Rig, time: number) {
  const credited = total(r.load);
  return oreDemand({
    rate: r.miningRate,
    start: +r.arrivalTime,
    room: Math.max(0, r.cargoLimit - credited),
    carry: -credited * minute,
  }, time);
}

// Search the first whole millisecond at which settlement would exhaust the deposit.
// A small remnant also collapses when the last working fleet fills, even if a later
// arrival would otherwise have room for the rest.
export function forecastDepletion(
  available: number, demand: Commitment[], collapseBelow: number, now: number,
) {
  if (!available || !demand.length) return null;
  let end = now;
  let room = 0;
  for (const d of [...demand].sort((a, b) => a.start - b.start)) {
    if (!d.rate) continue;
    if (room && d.start > end && available - room < collapseBelow) return end;
    end = Math.max(end, d.start + Math.ceil((d.room * minute - d.carry) / d.rate));
    room += d.room;
    if (room >= available) break;
  }
  if (room < available) return available - room < collapseBelow ? end : null;
  let lo = now;
  while (lo < end) {
    const mid = Math.floor((lo + end) / 2);
    if (demand.reduce((sum, d) => sum + oreDemand(d, mid), 0) >= available) end = mid;
    else lo = mid + 1;
  }
  return end;
}
function distribute(stock: Ore, rigs: Rig[], weights: number[], amount: number) {
  const shares = split(amount, weights);
  rigs.forEach((r, i) => {
    const chunk = take(stock, shares[i]);
    for (const k of materials) r.load[k] += chunk[k];
  });
}
export function extract(stock: Ore, reserve: number, rigs: Rig[], now: number) {
  const wanted = rigs.map((r) => demand(r, now));
  const available = Math.max(0, total(stock) - reserve);
  const requested = wanted.reduce((a, b) => a + b, 0);
  if (requested < available) {
    distribute(stock, rigs, wanted, requested);
    return null;
  }
  // Cumulative demand already accounts for staggered arrivals and full holds.
  if (!available) return now;
  let lo = Math.min(...rigs.map((r) => +r.arrivalTime)),
    hi = now;
  while (lo < hi) {
    const t = Math.floor((lo + hi) / 2);
    if (rigs.reduce((n, r) => n + demand(r, t), 0) >= available) hi = t;
    else lo = t + 1;
  }
  distribute(
    stock,
    rigs,
    rigs.map((r) => demand(r, hi)),
    available,
  );
  const late = rigs.filter((r) => +r.arrivalTime >= hi && !total(r.load));
  recoverDebris(stock, late, total(stock));
  return hi;
}
export function recoverDebris(stock: Ore, late: Rig[], reserve: number) {
  const limits = late.map((r) => Math.floor(r.cargoLimit * 0.15));
  distribute(
    stock,
    late,
    limits,
    Math.min(
      reserve,
      total(stock),
      limits.reduce((a, b) => a + b, 0),
    ),
  );
  for (const r of late) r.recovery = true;
}
