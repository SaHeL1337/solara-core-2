import { empty, materials, split, take, type Ore } from "../mining/rules";
import { spec as liveSpec } from "../rifts/rules";

export type Unit = { type: string; count: number };
// Minimum attack-to-defense ratio targeted by the fleet planner and scan raids.
export const suggestedMargin = 1.5;
export const defensePercent = (level: number) => 1.5 * Math.max(0, Math.min(20, level));
export const shieldPercent = (level: number) => Math.max(0, Math.min(25, level));

export function raidLoot(stock: Ore, capacity: number, shieldLevel = 0): Ore {
  const exposed = empty();
  for (const k of materials)
    exposed[k] = Math.floor((Math.max(0, stock[k]) * (100 - shieldPercent(shieldLevel))) / 100);
  return take(exposed, Math.max(0, Math.floor(capacity)));
}

// Round casualties once for the whole side, then apportion hulls across types
// and finally across allied rows. Splitting a fleet never changes total losses.
function survivors(rows: Unit[], won: boolean, fraction: number, attacking: boolean, spec: typeof liveSpec) {
  const remaining: Record<string, number> = {};
  const survivors = rows.map(() => 0);
  if (!won) return { remaining, survivors };
  const groups = new Map<string, number[]>();
  rows.forEach(({ type, count }, i) => {
    if (count <= 0 || !spec(type)) return;
    if (attacking && type === "COLONY_SHIP") {
      survivors[i] = count;
      remaining[type] = (remaining[type] ?? 0) + count;
      return;
    }
    const group = groups.get(type) ?? [];
    group.push(i);
    groups.set(type, group);
  });
  const shares = [...groups]
    .map(([type, indices]) => {
      const count = indices.reduce((sum, i) => sum + rows[i].count, 0);
      const cost = spec(type).cost.population;
      const ideal = count * fraction;
      return {
        type,
        count,
        indices,
        cost,
        lost: Math.floor(ideal),
        remainder: ideal - Math.floor(ideal),
      };
    })
    .sort((a, b) => b.remainder - a.remainder || a.type.localeCompare(b.type));
  const population = shares.reduce((n, g) => n + g.cost * g.count, 0);
  let budget = Math.round(population * fraction) - shares.reduce((n, g) => n + g.cost * g.lost, 0);
  let hulls = shares.reduce((n, g) => n + g.count - g.lost, 0);
  let military = shares.reduce((n, g) => n + (spec(g.type).offense ? g.count - g.lost : 0), 0);
  for (const g of shares) {
    if (g.remainder && budget >= g.cost && hulls > 1 && !(military === 1 && spec(g.type).offense)) {
      g.lost++;
      budget -= g.cost;
      hulls--;
      if (spec(g.type).offense) military--;
    }
    if (g.count > g.lost) remaining[g.type] = g.count - g.lost;
    const losses = split(
      g.lost,
      g.indices.map((i) => rows[i].count),
    );
    g.indices.forEach((i, j) => {
      survivors[i] = rows[i].count - losses[j];
    });
  }
  return { remaining, survivors };
}

export function resolveBattle(
  attackers: Unit[],
  defenders: Unit[],
  defenseLevel = 0,
  spec = liveSpec,
  nightDefense = false,
) {
  let light = 0,
    heavy = 0,
    vsLight = 0,
    vsHeavy = 0,
    armedLight = 0,
    armedHeavy = 0;
  for (const { type, count } of attackers) {
    const ship = spec(type);
    if (!ship?.offense || count <= 0) continue;
    if (ship.offenseType === "BATTLESHIP") heavy += count * ship.offense;
    else light += count * ship.offense;
  }
  for (const { type, count } of defenders) {
    const ship = spec(type);
    if (!ship || count <= 0) continue;
    const base = 100 + (ship.offense ? defensePercent(defenseLevel) : 0);
    const multiplier = nightDefense ? base * 2 : base;
    vsLight += count * ship.defVsFighter * multiplier;
    vsHeavy += count * ship.defVsBattleship * multiplier;
    if (ship.offense && defenseLevel > 0) {
      armedLight += count * ship.defVsFighter * multiplier;
      armedHeavy += count * ship.defVsBattleship * multiplier;
    }
  }
  vsLight /= 100;
  vsHeavy /= 100;
  // Each attack class contributes independently. Adding an escort cannot
  // increase the resistance encountered by ships already in the fleet.
  const totalAttackerOffense = light + heavy;
  const undefended = !vsLight && !vsHeavy;
  const ratio = undefended
    ? totalAttackerOffense || attackers.some((s) => s.type === "COLONY_SHIP" && s.count > 0)
      ? 1e9
      : 0
    : light / vsLight + heavy / vsHeavy;
  const draw = Math.abs(ratio - 1) < 1e-10;
  const attackerWon = !draw && ratio > 1;
  let fraction = undefended ? 0 : (attackerWon ? 1 / ratio : ratio) ** 1.5;
  // Fortified warships get one exchange even against overwhelming numbers.
  // Re-evaluate the same mixed attack against only those ships. For a fixed
  // attacking mix the minimum number of casualties is independent of its size.
  if (attackerWon && armedLight && armedHeavy) {
    const armedRatio = light / (armedLight / 100) + heavy / (armedHeavy / 100);
    fraction = Math.max(fraction, 0.65 / armedRatio);
  }
  const attack = survivors(attackers, attackerWon, fraction, true, spec);
  const defense = survivors(defenders, !draw && !attackerWon, fraction, false, spec);
  let cargo = 0,
    occupation = 0;
  for (const [type, count] of Object.entries(attack.remaining)) {
    const ship = spec(type);
    if (!ship.offense) continue;
    cargo += ship.capacity * count;
    occupation += ship.cost.population * count;
  }
  // Show whole points without presenting a close victory as an exact tie.
  const effective = ratio ? totalAttackerOffense / ratio : vsLight;
  const rounded = Math.round(effective + 1e-9);
  const totalDefenderDefense = undefended
    ? 0
    : draw
      ? totalAttackerOffense
      : attackerWon
        ? Math.min(totalAttackerOffense - 1, rounded)
        : Math.max(totalAttackerOffense + 1, rounded);
  return {
    attackerWon,
    nightDefense,
    draw,
    ratio,
    totalAttackerOffense,
    totalDefenderDefense,
    attackerRemaining: attack.remaining,
    defenderRemaining: defense.remaining,
    attackerSurvivors: attack.survivors,
    defenderSurvivors: defense.survivors,
    cargo,
    occupation,
  };
}
