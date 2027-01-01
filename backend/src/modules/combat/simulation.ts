import { isNight } from "./night";
import { ships, gameConfig } from "../../config/balance";
import {
  conquestForecast,
  holdingPopulation,
  occupationAt,
  siegeDamage,
} from "../conquest/progress";
import { empty, materials, total, type Ore } from "../mining/rules";
import { spec } from "../rifts/rules";
import { raidLoot, resolveBattle, suggestedMargin, type Unit } from "./engine";
import { raidReturn } from "../frontier/pirates";

type Counts = Record<string, number>;
type Plan = {
  mission: "ATTACK" | "CONQUER" | "HOLD" | "SUPPORT";
  ships?: Counts;
  waves?: Counts[];
  defenders: Counts;
  holding?: Counts;
  defenseLevel: number;
  shieldLevel: number;
  stock?: Ore;
  pirate?: boolean;
  active?: boolean;
  neutral?: boolean;
  lastStand?: boolean;
  practiceHour?: number;
  flightSeconds?: number;
  waveSeconds?: number[];
  distance?: number;
  defenseCarry?: number;
  conquestPoints?: number;
  conquestPointsRequired?: number;
  nextTickAt?: string;
  suggest?: boolean;
  available?: Counts;
};

const bounded = (n: number, max = 1e7) => Number.isSafeInteger(n) && n >= 0 && n <= max;
function counts(v: Counts) {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.entries(v).every(
      ([k, n]) => Object.prototype.hasOwnProperty.call(ships, k) && bounded(n),
    )
  );
}
function manifest(v: Counts, mission: Plan["mission"]) {
  return (
    counts(v) &&
    Object.entries(v).every(
      ([k, n]) =>
        !n || spec(k).offense > 0 || (mission === "CONQUER" && k === "COLONY_SHIP" && n === 1),
    )
  );
}
// Strictly a calculator. No target IDs, database reads or private intelligence.
export function validPlan(p: Plan) {
  return (
    !!p &&
    (p.pirate === undefined ||
      (p.pirate === true && p.mission === "ATTACK" && !!p.stock && !p.waves)) &&
    ["ATTACK", "CONQUER", "HOLD", "SUPPORT"].includes(p.mission) &&
    [p.suggest, p.active, p.neutral, p.lastStand].every(
      (v) => v === undefined || typeof v === "boolean",
    ) &&
    bounded(p.defenseLevel, 20) &&
    bounded(p.shieldLevel, 25) &&
    bounded(p.defenseCarry ?? 0, 10000) &&
    (p.practiceHour === undefined || p.practiceHour === 12 || p.practiceHour === 22) &&
    bounded(p.flightSeconds ?? 0, 1e9) &&
    (p.distance === undefined ||
      (Number.isFinite(p.distance) && p.distance >= 0 && p.distance <= 1e6)) &&
    (p.waveSeconds === undefined ||
      (Array.isArray(p.waveSeconds) &&
        p.waveSeconds.length === p.waves?.length &&
        p.waveSeconds.every((s) => bounded(s, 1e9)))) &&
    (p.conquestPoints === undefined ||
      (Number.isFinite(p.conquestPoints) && p.conquestPoints >= 0 && p.conquestPoints <= 1e7)) &&
    (p.conquestPointsRequired === undefined ||
      (bounded(p.conquestPointsRequired) && p.conquestPointsRequired > 0)) &&
    (p.nextTickAt === undefined ||
      (typeof p.nextTickAt === "string" && Math.abs(Date.parse(p.nextTickAt)) < 8e15)) &&
    (p.stock === undefined ||
      (p.stock && materials.every((k) => bounded(p.stock![k], 2147483647)))) &&
    counts(p.defenders) &&
    counts(p.holding ?? {}) &&
    counts(p.available ?? {}) &&
    manifest(p.ships ?? {}, p.mission) &&
    (p.waves === undefined ||
      (p.mission !== "CONQUER" &&
        Array.isArray(p.waves) &&
        p.waves.length > 0 &&
        p.waves.length <= 1000 &&
        p.waves.every((w) => manifest(w, p.mission))))
  );
}
const units = (counts: Counts): Unit[] =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([type, count]) => ({ type, count }));
function add(a: Counts, b: Counts) {
  for (const [k, v] of Object.entries(b)) a[k] = (a[k] ?? 0) + v;
}
function predict(p: Plan, selected: Counts, defenders: Counts, now: Date) {
  const level = p.neutral || p.pirate ? 0 : p.defenseLevel;
  const guard = p.mission === "SUPPORT" && !p.active;
  const hold = p.mission === "HOLD";
  const battle = resolveBattle(
    units(selected),
    guard || hold ? [] : units(defenders),
    p.mission === "SUPPORT" ? 0 : level,
    undefined,
    !p.neutral && !p.pirate && (p.mission === "ATTACK" || p.mission === "CONQUER") && isNight(+now),
  );
  const loot =
    p.stock && p.mission === "ATTACK" ? raidLoot(p.stock, battle.cargo, p.shieldLevel) : undefined;
  const occupying = { ...battle.attackerRemaining };
  if (hold) add(occupying, p.holding ?? {});
  const strength = hold ? holdingPopulation([{ ships: units(occupying) }]) : battle.occupation;
  const siege =
    hold || (p.mission === "CONQUER" && battle.attackerWon)
      ? conquestForecast(
          {
            conquestPoints: hold ? (p.conquestPoints ?? 0) : 0,
            conquestPointsRequired:
              p.conquestPointsRequired ?? gameConfig.conquest.conquestPointsRequired,
            lastTickAt: now,
            nextTickAt: hold && p.nextTickAt ? new Date(p.nextTickAt) : undefined,
            lastStand: p.lastStand,
            defenseCarry: hold ? p.defenseCarry : 0,
          },
          strength,
          now,
          !!p.neutral,
          siegeDamage(level),
          units(occupying),
        )
      : undefined;
  if (p.pirate && p.stock) {
    const { cargo, salvage, replacement, profit, field } = raidReturn(
      p.stock,
      units(selected),
      units(defenders),
      battle,
    );
    return {
      ...battle,
      loot: cargo,
      siege,
      raid: { salvage: total(salvage), replacement, profit, field: field && total(field) },
    };
  }
  return { ...battle, loot, siege };
}

function arrival(p: Plan, launch: Date, candidate?: Counts) {
  // A suggested formation may be slower than the ships currently selected.
  if (candidate && p.distance != null) {
    const speed = Math.min(...units(candidate).map(({ type }) => spec(type).distancePerSecond));
    return new Date(+launch + Math.ceil(p.distance / speed) * 1000);
  }
  return new Date(+launch + (p.flightSeconds ?? 0) * 1000);
}

// Keep at least a fifth of every warship type home. Use the best available
// counter first. Find a useful margin and enough surviving holds for the prize.
function suggest(p: Plan, now: Date) {
  const guard = p.mission === "SUPPORT" && !p.active;
  const defense = p.neutral || p.mission === "SUPPORT" ? 0 : p.defenseLevel;
  const defenders = units(p.defenders);
  const available = p.available ?? {};
  const selected: Counts = {};
  if (p.mission === "CONQUER") {
    if (!available.COLONY_SHIP) return {};
    selected.COLONY_SHIP = 1;
    if (p.neutral && !defenders.length) return selected;
  }
  const score = (type: string) => {
    const ship = spec(type);
    const power = defenders.length
      ? resolveBattle([{ type, count: 1 }], defenders, defense).ratio
      : ship.offense;
    if (p.mission === "ATTACK" && !defenders.length) return ship.capacity / ship.cost.population;
    return (guard ? ship.defVsFighter + ship.defVsBattleship : power) / ship.cost.population;
  };
  const choices = units(available)
    .filter((s) => spec(s.type).offense > 0)
    .sort((a, b) => score(b.type) - score(a.type));
  const loot = p.stock ? total(raidLoot(p.stock, Number.MAX_SAFE_INTEGER, p.shieldLevel)) : 0;
  const enough = () => {
    const r = predict(p, selected, p.defenders, arrival(p, now, selected));
    if (guard) return false;
    if (p.mission === "HOLD") return !r.siege?.failing && r.occupation >= 10;
    if (!r.attackerWon || r.ratio < suggestedMargin || r.siege?.failing) return false;
    if (p.mission === "ATTACK") return r.cargo >= loot;
    return p.mission !== "CONQUER" || !!p.neutral || r.occupation >= 25;
  };
  for (const { type, count } of choices) {
    const n = Math.floor(count * 0.8);
    if (!n) continue;
    selected[type] = n;
    if (!enough()) continue;
    let lo = 1,
      hi = n;
    while (lo < hi) {
      selected[type] = Math.floor((lo + hi) / 2);
      if (enough()) hi = selected[type];
      else lo = selected[type] + 1;
    }
    selected[type] = lo;
    break;
  }
  return selected;
}

export function simulate(p: Plan, now = new Date()) {
  if (p.practiceHour !== undefined) {
    now = new Date(now);
    now.setUTCHours(p.practiceHour, 0, 0, 0);
  }
  if (!p.active || !p.nextTickAt || !p.flightSeconds || !["HOLD", "SUPPORT"].includes(p.mission))
    return calculate(p, now);
  const known = units(p.mission === "HOLD" ? (p.holding ?? {}) : p.defenders);
  const c = {
    conquestPoints: p.conquestPoints ?? 0,
    conquestPointsRequired: p.conquestPointsRequired ?? gameConfig.conquest.conquestPointsRequired,
    lastTickAt: now,
    nextTickAt: new Date(p.nextTickAt),
    defenseCarry: p.defenseCarry,
    lastStand: p.lastStand,
  };
  const siege = conquestForecast(
    c,
    holdingPopulation([{ ships: known }]),
    now,
    !!p.neutral,
    p.neutral ? 0 : siegeDamage(p.defenseLevel),
    known,
  );
  const eta = +now + p.flightSeconds * 1000;
  const projection = occupationAt({ ...c, ...siege }, known, eta);
  if (!projection) return { ...calculate(p, now), endedBeforeArrival: true };
  const fleet: Counts = {};
  for (const { type, count } of projection.ships)
    if (count) fleet[type] = (fleet[type] ?? 0) + count;
  const revised = {
    ...p,
    nextTickAt: projection.nextTickAt.toISOString(),
    conquestPoints: projection.conquestPoints,
    defenseCarry: projection.defenseCarry,
    ...(p.mission === "HOLD" ? { holding: fleet } : { defenders: fleet }),
  };
  return { ...calculate(revised, now), projectedDefenders: fleet };
}

function raidProfit(sent: Counts, remaining: Counts, loot?: Ore) {
  if (!loot) return;
  return (
    total(loot) -
    Object.entries(sent).reduce(
      (sum, [type, count]) => sum + (count - (remaining[type] ?? 0)) * total(spec(type).cost),
      0,
    )
  );
}

function calculate(p: Plan, now: Date) {
  const suggestion = p.suggest ? suggest(p, now) : undefined;
  const impact = arrival(p, now, suggestion);
  if (!p.waves) {
    const sent = suggestion ?? p.ships ?? {};
    const battle = predict(p, sent, p.defenders, impact);
    const profit = p.pirate ? undefined : raidProfit(sent, battle.attackerRemaining, battle.loot);
    return { ...battle, suggestion, profit };
  }
  const stock = p.stock && { ...p.stock };
  const loot = stock && p.mission === "ATTACK" ? empty() : undefined;
  const attackerRemaining: Counts = {};
  let defenders = p.defenders,
    cargo = 0,
    occupation = 0,
    finished = false;
  const waves = p.waves.map((selected, i) => {
    const at = p.waveSeconds ? new Date(+now + p.waveSeconds[i] * 1000) : impact;
    const wave = finished
      ? { ...predict({ ...p, active: false }, selected, {}, at), skipped: true }
      : predict({ ...p, stock }, selected, defenders, at);
    if (wave.loot && stock && loot)
      for (const k of materials) {
        stock[k] -= wave.loot[k];
        loot[k] += wave.loot[k];
      }
    add(attackerRemaining, wave.attackerRemaining);
    cargo += wave.cargo;
    occupation += wave.occupation;
    defenders = wave.defenderRemaining;
    if (p.mission === "SUPPORT" && p.active && (wave.attackerWon || wave.draw)) finished = true;
    return wave;
  });
  const skipped = waves.findIndex((w) => "skipped" in w);
  const result =
    p.mission === "HOLD"
      ? predict(p, attackerRemaining, {}, impact)
      : waves[skipped < 0 ? waves.length - 1 : skipped - 1];
  const sent: Counts = {};
  for (const wave of p.waves) add(sent, wave);
  const profit = raidProfit(sent, attackerRemaining, loot);
  return { ...result, attackerRemaining, occupation, cargo, waves, loot, profit };
}
