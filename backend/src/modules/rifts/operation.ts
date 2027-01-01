import { resolveBattle, type Unit } from "../combat/engine";
import { life, minute, stage, stageLength, strength, tiers, spec, type Entry } from "./rules";

export type Counts = Record<string, number>;
export type Station = { id: string; userId: string; arrivalTime: Date; ships: Unit[] };
export type Opening = {
  openedAt: Date;
  lastTickAt: Date;
  startTier: number;
  signature: number;
  seal: number;
  garrison: unknown;
};
export type Battle = {
  at: number;
  level: number;
  mark: number;
  assault: boolean;
  won: boolean;
  draw: boolean;
  allies: Counts;
  enemy: Counts;
  left: Counts;
  remaining: Counts;
};
export type Context = { rift: Opening; fleets: Station[]; entries: Entry[] };
export const units = (counts: Counts): Unit[] =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([type, count]) => ({ type, count }));
export function totals(rows: Unit[]) {
  const result: Counts = {};
  for (const s of rows) if (s.count > 0) result[s.type] = (result[s.type] ?? 0) + s.count;
  return result;
}
export function clock(w: Opening) {
  return +w.openedAt - (w.startTier - 1) * stageLength;
}
export function tierForRoll(n: number) {
  return n < 70 ? 1 : n < 95 ? 2 : 3;
}

// An opening's signature fixes its variation for every planner, worker and restart.
// 0 is the standard profile. Negative signatures grandfather existing expeditions.
export function profile(signature: number, level: number) {
  const tier = tiers[level - 1];
  const effort = signature > 0 ? 80 + (signature % 41) : 100;
  const opposition = signature > 0 ? 80 + (Math.floor(signature / 41) % 41) : 100;
  const pool = Math.round((tier.pool * (effort + opposition)) / 200);
  const cost = Math.round((tier.cost * effort) / 100);
  const steps = signature < 0 ? 1 : [2, 3, 4, 5, 10][level - 1];
  const waves = Array.from({ length: steps - 1 }, (_, i) => {
    const roll = (Math.imul(signature + 17 + i * 31 + level * 37, 2654435761) >>> 0) % 101;
    const size = opposition / 100;
    const fighters = Math.max(
      1,
      Math.round(
        [opposition >= 114 ? 2 : 1, 2 + roll / 50, 6 + roll / 12, 32 + roll / 3, 125 + roll * 1.6][
          level - 1
        ] * size,
      ),
    );
    const heavy = Math.round(
      [0, 0, (100 - roll) / 50, (100 - roll) / 10, 12 + (100 - roll) / 2][level - 1] * size,
    );
    const enemy: Counts = { FIGHTER: fighters };
    if (heavy) enemy.BATTLESHIP = heavy;
    return { mark: (i + 1) / steps, enemy };
  });
  return { ...tier, pool, cost, waves };
}

export const sealOf = (w: Opening, entries: Entry[]) =>
  Math.max(
    w.seal,
    entries.reduce((n, e) => n + e.work, 0),
  );

// Play forward across arrivals, escalation and battles. Forecasts and settlement use
// exactly the same sequence. Never mutate the caller's Prisma rows or ship manifest.
export function simulate({ rift: w, fleets, entries }: Context, until = clock(w) + life) {
  const opened = clock(w);
  const end = Math.min(until, opened + life);
  let t = +w.lastTickAt;
  let progress = sealOf(w, entries);
  const account = new Map(entries.map((e) => [e.userId, { ...e }]));
  function credit(id: string) {
    const row = account.get(id) ?? {
      userId: id,
      minutes: 0,
      strengthMinutes: 0,
      work: 0,
      combat: 0,
    };
    account.set(id, row);
    return row;
  }
  const arrivals = fleets
    .map((f) => ({ ...f, ships: f.ships.filter((s) => s.count > 0).map((s) => ({ ...s })) }))
    .sort((a, b) => +a.arrivalTime - +b.arrivalTime || a.id.localeCompare(b.id));
  const active: Station[] = [];
  let i = 0;
  let garrison = units(w.garrison as Counts);
  const fights: { report: Battle; fleetIds: string[] }[] = [];
  function fight(enemy: Unit[], assault: boolean, level: number) {
    const rows = active.flatMap((f) =>
      f.ships.filter((s) => s.count > 0).map((ship) => ({ ship, id: f.userId })),
    );
    const allied = rows.map((r) => r.ship);
    const battle = assault ? resolveBattle(allied, enemy) : resolveBattle(enemy, allied);
    const won = !battle.draw && battle.attackerWon === assault;
    const left = assault ? battle.attackerRemaining : battle.defenderRemaining;
    const remaining = assault ? battle.defenderRemaining : battle.attackerRemaining;
    const survivors = assault ? battle.attackerSurvivors : battle.defenderSurvivors;
    const fleetIds = active.filter((f) => strength(f.ships) > 0).map((f) => f.id);
    fights.push({
      fleetIds,
      report: {
        at: Math.round(t),
        mark: progress,
        level,
        assault,
        won,
        draw: battle.draw,
        allies: totals(allied),
        enemy: totals(enemy),
        left,
        remaining,
      },
    });
    // A victory earns a fixed amount per enemy wave. Cap each commander's
    // contribution at the defense needed for that weapon type, across all origins.
    if (won) {
      const powers = new Map<string, number>();
      const light = strength(enemy.filter((s) => spec(s.type).offenseType === "FIGHTER"));
      const heavy = strength(enemy) - light;
      for (const {
        ship: { type, count },
        id,
      } of rows) {
        const s = spec(type);
        const value = assault
          ? s.offense
          : (light * s.defVsFighter + heavy * s.defVsBattleship) / (light + heavy);
        powers.set(id, (powers.get(id) ?? 0) + count * value);
      }
      const cap = assault ? battle.totalDefenderDefense : light + heavy;
      const total = [...powers.values()].reduce((n, p) => n + Math.min(p, cap), 0);
      for (const [id, p] of powers) {
        const entry = credit(id);
        entry.combat = (entry.combat ?? 0) + ((light + heavy) * Math.min(p, cap)) / total;
      }
    }
    rows.forEach(({ ship }, index) => (ship.count = survivors[index]));
    garrison = units(remaining);
  }
  while (t < end && progress < 1) {
    const level = stage(opened, t);
    while (i < arrivals.length && +arrivals[i].arrivalTime <= t) active.push(arrivals[i++]);
    if (garrison.length && active.some((f) => strength(f.ships) > 0)) fight(garrison, true, level);
    const rules = profile(w.signature, level);
    const next = rules.waves.find((wave) => wave.mark > progress + 1e-10);
    const target = next?.mark ?? 1;
    const forces = new Map<string, number>();
    for (const f of active) {
      const p = strength(f.ships);
      if (p) forces.set(f.userId, (forces.get(f.userId) ?? 0) + p);
    }
    const power = [...forces.values()].reduce((n, p) => n + p, 0);
    const boundary = Math.min(
      end,
      i < arrivals.length ? +arrivals[i].arrivalTime : Infinity,
      level === 5 ? Infinity : opened + level * stageLength,
    );
    if (!power) {
      t = boundary;
      continue;
    }
    const speed = Math.min(0.1, power / rules.cost);
    const needed = (target - progress) / speed;
    const reached = t + needed * minute <= boundary + 0.001;
    const elapsed = reached ? needed : (boundary - t) / minute;
    for (const [id, p] of forces) {
      const row = credit(id);
      row.work += (elapsed * speed * p) / power;
      row.minutes += elapsed;
      row.strengthMinutes += elapsed * p;
    }
    progress = reached ? target : progress + elapsed * speed;
    t = reached ? Math.min(boundary, t + elapsed * minute) : boundary;
    if (reached && next) fight(units(next.enemy), false, level);
  }
  return {
    progress,
    closed: progress >= 1 ? t : null,
    level: stage(opened, t),
    entries: [...account.values()],
    fleets: arrivals,
    fights,
    garrison: totals(garrison),
  };
}
