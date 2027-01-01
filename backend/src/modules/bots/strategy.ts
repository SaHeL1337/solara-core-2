import { mines } from "../../config/balance";
import { equipment, total } from "../mining/rules";
import type { View } from "./observe";
import { skills, strategies } from "./profiles";
import { nextVisit, random, type Choice } from "./rules";

const hour = 3600000;
export type Strategy = ReturnType<typeof assess>;
export const stage = (v: View) =>
  Math.min(...mines.map((k) => (v.builds[k]?.targetLevel ?? 1) - 1));
export const count = (v: View, k: string) =>
  (v.p.home[k] || 0) + (v.p.away[k] || 0) + (v.p.pending[k] || 0);

export function assess(v: View) {
  const { p, now, style } = v;
  const skill = v.memory.skill ?? "Average";
  const grade = Math.max(0, skills.indexOf(skill));
  const s = stage(v);
  const remaining = (v.until ?? Infinity) - now;
  // One roll per visit, independent of how frequently the worker polls.
  const preparing =
    remaining > 0 &&
    remaining <= [70, 105, 145, 180][grade] * 1000 &&
    random(v.id + "/pack/" + v.until)() < [0.32, 0.68, 0.88, 0.97][grade];
  const horizon =
    preparing && v.until ? Math.ceil((nextVisit(v.id, v.routine, v.until) - now) / 1000) : 0;

  const capacity = v.deliveries.reduce((n, f) => n + f.cargoLimit, 0);
  const delivered = v.deliveries.reduce((n, f) => n + (f.deliveredOre ?? 0), 0);
  const collected = v.deliveries.reduce(
    (n, f) => n + f.resources.reduce((a, r) => a + r.amount, 0),
    0,
  );
  const yieldPct = capacity ? Math.round((100 * delivered) / capacity) : 0;
  const overflow = collected > 0 && delivered < 0.85 * collected;
  const gear = equipment(v.research.researched, v.research.playerClass);
  const holds = (fleet: Record<string, number>) =>
    (fleet.MINER ?? 0) * gear.MINER.capacity + (fleet.EXCAVATOR ?? 0) * gear.EXCAVATOR.capacity;
  const working = holds(p.away),
    idle = holds(p.home);
  const utilization = working / Math.max(1, working + idle);
  // Include ore left behind even on a field already being worked.
  // The public manifest reserves the remaining holds of inbound fleets.
  const demand = v.fields.reduce((sum, f) => {
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    const arrival = (v.launchAt ?? now) + Math.ceil(d / gear.MINER.speed) * 1000;
    if (
      d > v.policy.range ||
      (f.expiresAt && +f.expiresAt <= arrival) ||
      (f.depletion && f.depletion <= arrival)
    )
      return sum;
    const promised = f.demand.reduce((n, a) => n + Math.max(0, a.room), 0);
    return sum + Math.max(0, f.available - promised);
  }, 0);
  const unmet = Math.max(0, Math.floor(demand - idle - holds(p.pending)));
  const busy = utilization >= 0.65 && unmet > 0 && (!capacity || yieldPct >= 60) && !overflow;
  const profit = v.raids.reduce((n, r) => n + r, 0);
  const winning = profit > 0 && v.raids.filter((n) => n > 0).length > v.raids.length / 2;
  const losing = v.raids.length >= 2 && profit < 0;
  const recent = v.battles.filter(
    (b) => now - b.at < 6 * hour && (b.attacking ? b.origin === p.id : b.x === p.x && b.y === p.y),
  );
  const losses = recent.reduce((n, b) => n + (b.lost ?? 0), 0);
  const hit = recent.some((b) => !b.attacking && !b.won && b.meaningful !== false);
  const inventory = Object.keys(v.hulls).reduce(
    (n, k) => n + (v.hulls[k].offense > 0 ? count(v, k) * total(v.hulls[k].cost) : 0),
    0,
  );
  const last = v.memory.fleets?.[p.id];
  const change = last && now - last.at < 6 * hour ? inventory - last.value : undefined;
  const attrition =
    (change !== undefined && change < -500 && losses > 0) ||
    (change === undefined && losses > Math.max(500, inventory * 0.4));
  // No fleet size inference from warnings, points or proximity. Use only a
  // recent personal scan with the matching owner, including dated away ships.
  const offensive = (k: string) => v.hulls[k]?.offense ?? 0;
  const own = Object.keys(p.home).reduce((n, k) => n + p.home[k] * offensive(k), 0);
  const rival = v.worlds.some((w) => {
    const r = w.report;
    if (
      w.owner === "SYSTEM" ||
      w.protected ||
      !r?.ships ||
      !r.fleetAt ||
      r.fleetAt > now ||
      now - r.fleetAt > hour ||
      Math.hypot(w.x - p.x, w.y - p.y) > Math.min(32, v.policy.range)
    )
      return false;
    const power = [...r.ships, ...r.returning.flatMap((f) => f.ships)].reduce(
      (n, h) => n + h.count * offensive(h.type),
      0,
    );
    return power > Math.max(own * 1.35, offensive("FIGHTER") * Math.max(8, 2 * s));
  });
  // Long memory changes the mix at home without suspending expansion for days.
  const enemy = v.localRival;
  const fortify = !!enemy && enemy.pressure >= Math.max(6, s);
  const danger = !!(p.incoming || p.siege || hit || rival || attrition);
  const recovering =
    (hit || attrition) &&
    ((p.home.FIGHTER ?? 0) + (p.home.SENTINEL ?? 0) < Math.max(8, s * 3) || (!idle && !working));
  const reserve = Math.min(
    95,
    v.policy.reserve +
      (style === "Defender" ? 15 : 0) +
      (p.incoming ? 35 : recovering ? 45 : danger ? 24 : fortify ? 10 : 0),
  );
  const industrial = style === "Miner" || (style === "Builder" && busy && !winning);
  const aggressive = style === "Raider" || (style === "Builder" && winning && !losing);
  const defensive = style === "Defender";
  const economy = style === "Trader";
  const scale = [0.7, 1, 1.35, 1.7][grade];
  const baseMining = Math.ceil(s * (industrial ? 4 : economy || defensive ? 1.3 : 2) * scale);
  const miningTarget = busy
    ? Math.max(
        baseMining,
        Math.ceil(
          (idle + working + Math.min(unmet, (working + idle) * (0.35 + grade * 0.2))) /
            gear.MINER.capacity,
        ),
      )
    : (idle > working && (capacity || !unmet)) || overflow || (capacity && yieldPct < 50)
      ? Math.min(baseMining, count(v, "MINER"))
      : baseMining;
  const miningGrowth = Math.max(
    0,
    miningTarget - Math.ceil((idle + working + holds(p.pending)) / gear.MINER.capacity),
  );
  // Size the next wing from local development and realised returns. The
  // extra investment starts after the opening mines and never compounds.
  const mature = Math.max(0, s - 7);
  const ambition = [0, 0, 1, 3][grade];
  const fighterBase = Math.ceil(
    s * (aggressive ? 5 : style === "Pioneer" ? 3 : 2) * scale +
      mature * ambition * (aggressive ? 3 : 2),
  );
  // Reinvest profit against a baseline, never compound yesterday's same
  // win every few seconds. Deployed wings can justify another sortie.
  const earned = Math.floor(
    Math.max(0, profit) / Math.max(1, v.hulls.FIGHTER ? total(v.hulls.FIGHTER.cost) : 1),
  );
  const deployed = p.away.FIGHTER ?? 0;
  const reinvest = winning ? Math.min(earned, mature * ambition * 3) : 0;
  const fighters = Math.max(
    fighterBase,
    winning
      ? Math.max(fighterBase + earned + reinvest, Math.ceil(deployed * (aggressive ? 2 : 1.55)))
      : 0,
    danger ? s * 5 : 0,
  );
  const baseline = Math.ceil(
    s * (defensive ? 3 : danger ? 2 : 0.55) * scale + mature * ambition * (defensive ? 3 : 2),
  );
  // A single large raid on a small outpost should not consume all future income.
  const counter = fortify
    ? Math.ceil(Math.min(s * [3, 5, 9, 14][grade], enemy.pressure * [0.25, 0.45, 0.75, 1][grade]))
    : 0;
  const intercept = fortify && enemy.weapons === "light" && v.hulls.BULWARK?.meetsRequirements;
  const bulwarks = v.hulls.BULWARK?.meetsRequirements
    ? Math.max(
        Math.floor(s / (defensive || aggressive ? 1.5 : 3)),
        intercept ? Math.ceil(counter / 10) : 0,
      )
    : 0;
  const guards = Math.max(baseline, Math.ceil(counter * (intercept ? 0.65 : 1)));
  const crew =
    miningGrowth * (v.hulls.MINER?.cost.population ?? 0) +
    Math.max(0, fighters - count(v, "FIGHTER")) +
    Math.max(0, guards - count(v, "SENTINEL")) +
    Math.max(0, bulwarks - count(v, "BULWARK")) * (v.hulls.BULWARK?.cost.population ?? 0);
  return {
    inventory,
    change,
    skill,
    grade,
    strategy: strategies[style] ?? style,
    preparing,
    horizon,
    reserve,
    danger,
    recovering,
    rival,
    losses,
    attrition,
    profit,
    raids: v.raids.length,
    winning,
    losing,
    trips: v.deliveries.length,
    yieldPct,
    overflow,
    utilization: Math.round(utilization * 100),
    unmet,
    busy,
    industrial,
    aggressive,
    defensive,
    economy,
    crew,
    miningGrowth,
    fighters,
    guards,
    bulwarks,
    fortify,
    enemy,
  };
}

// Include deployed ships in the reserve. Successive orders must not spend
// the same safety margin repeatedly while earlier waves are still away.
export function deployable(v: View, p: View["p"], type: string, relief = false) {
  const home = p.home[type] ?? 0;
  const a = v.strategy ?? assess(v);
  const reserve =
    p.id === v.p.id
      ? a.reserve
      : Math.min(95, v.policy.reserve + (v.style === "Defender" ? 15 : 0) + (p.incoming ? 35 : 0));
  const guard = type === "SENTINEL" || type === "BULWARK";
  const keep =
    !relief && guard && (a.grade >= 2 || a.defensive || a.fortify)
      ? Math.max(reserve, a.fortify ? 90 : 70)
      : reserve;
  return Math.max(0, home - Math.ceil(((home + (p.away[type] ?? 0)) * keep) / 100));
}

export function preference(v: View, a: Strategy, c: Choice) {
  let bonus = 0;
  const k = c.activity;
  if (a.preparing) {
    if (k === "Build") bonus += v.p.construction.length ? 18 : 28;
    if (k === "Research") bonus += 18;
    if (k === "Mining") bonus += 23;
    if (k === "Ships") bonus += v.p.yard ? 9 : 15;
    if (k === "Defense") bonus += 32;
  }
  if (k === "Defense" && a.danger) bonus += 18;
  if (a.grade >= 2 && k === "Expand") bonus += a.grade === 3 ? 14 : 6;
  const action = c.action;
  if (a.grade >= 2 && action.kind === "upgrade" && mines.some((m) => m === action.type))
    bonus += a.grade === 3 ? 12 : 6;
  if (c.action.kind === "research") {
    const tech = c.action.type;
    if (
      v.style === "Pioneer" &&
      ["AUTO_FREIGHT", "FAST_FREIGHT", "AUTO_BUILD", "PLANNING"].includes(tech)
    )
      bonus += 16;
    if (a.aggressive && ["LOGISTICS", "ASSEMBLY", "COMMANDER_ATTACK_1"].includes(tech)) bonus += 16;
    if (a.defensive && ["BASTION_SHIELD_1", "ASSEMBLY"].includes(tech)) bonus += 16;
    if (a.economy && ["PRODUCTION_2", "HARVESTER_PROD", "INDUSTRIAL"].includes(tech)) bonus += 16;
  }
  if (k === "Raid" && a.losing) bonus -= 25;
  if (k === "Raid" && a.winning) bonus += 11;
  if (a.economy && ["Research", "Trade"].includes(k)) bonus += 15;
  if (v.style === "Pioneer" && ["Expand", "Freight"].includes(k)) bonus += 17;
  if (v.style === "Builder" && ((k === "Mining" && a.busy) || (k === "Raid" && a.winning)))
    bonus += 18;
  return bonus;
}
