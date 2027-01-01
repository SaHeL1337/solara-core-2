import type { Unit } from "../combat/engine";
import { simulate } from "../combat/simulation";
import { minimum } from "../conquest/progress";
import type { Counts } from "../empire/holdings";
import { total, type Ore } from "../mining/rules";
import { spec } from "../rifts/rules";
import type { View } from "./observe";

type Wave = { originId: string; ships: Counts };
type Intel = NonNullable<View["worlds"][number]["report"]>;
export const units = (ships: Counts) =>
  Object.entries(ships)
    .filter(([, count]) => count > 0)
    .map(([type, count]) => ({ type, count }));

// Consider an escort of one attack class as well as a mixed force. Keep
// defenders home when a smaller counter fleet would bring back more cargo.
export function formations(ships: Counts) {
  const groups = new Map<string, Counts>();
  for (const [type, count] of Object.entries(ships)) {
    const kind = spec(type).offenseType;
    const group = groups.get(kind) ?? {};
    group[type] = count;
    groups.set(kind, group);
  }
  return groups.size > 1 ? [ships, ...groups.values()] : [ships];
}

export function garrison(report: Intel, arrival: number) {
  return [
    ...(report.ships ?? []),
    ...report.returning.flatMap((f) => (!f.at || f.at <= arrival ? f.ships : [])),
  ];
}

function counts(rows: Unit[]) {
  const result: Counts = {};
  for (const { type, count } of rows) result[type] = (result[type] ?? 0) + count;
  return result;
}

// Use the player simulator, including its stock and casualty carry between
// waves. The planner adds its own willingness to risk losses.
export function estimateRaid(
  waves: Wave[],
  defenders: Unit[],
  defenseLevel: number,
  stock: Ore,
  shieldLevel: number,
  arrival: number,
  neutral: boolean,
) {
  const result = simulate(
    {
      neutral,
      mission: "ATTACK",
      waves: waves.map((wave) => wave.ships),
      defenders: counts(defenders),
      defenseLevel,
      stock,
      shieldLevel,
    },
    new Date(arrival),
  );
  const launched = counts(waves.flatMap((wave) => units(wave.ships)));
  let losses = 0;
  for (const [type, count] of Object.entries(launched)) {
    const lost = count - (result.attackerRemaining[type] ?? 0);
    losses += lost;
  }
  const loot = result.loot ? total(result.loot) : 0;
  return {
    loot,
    cost: loot - (result.profit ?? 0),
    losses,
    margin: result.ratio,
    nightDefense: result.nightDefense,
  };
}

export function estimateConquest(
  escorts: Counts,
  defenders: Unit[],
  defenseLevel: number,
  neutral: boolean,
  lastStand: boolean,
  at: number,
) {
  const battle = simulate(
    {
      mission: "CONQUER",
      ships: { ...escorts, COLONY_SHIP: 1 },
      defenders: counts(defenders),
      defenseLevel,
      neutral,
      lastStand,
      shieldLevel: 0,
    },
    new Date(at),
  );
  if (!battle.siege || battle.siege.failing || (!neutral && battle.occupation < minimum)) return;
  return {
    nightDefense: battle.nightDefense,
    strength: battle.occupation,
    minutes: battle.siege.estimatedMinutesRemaining,
    ratio: battle.ratio,
  };
}
