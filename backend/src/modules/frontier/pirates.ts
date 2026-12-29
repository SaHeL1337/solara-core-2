import { resolveBattle, type Unit } from "../combat/engine";
import { empty, materials, take, total, type Ore } from "../mining/rules";
import { spec as liveSpec } from "../rifts/rules";

// All amounts are physical cargo. Flux is a separate roll on victory.
export const pirates = {
  scout: {
    name: "Pirate scout",
    fighters: 1,
    bulwarks: 0,
    sentinels: 0,
    titanium: 75,
    silicate: 55,
    isotope: 70,
    chance: 10,
    respawn: 6,
  },
  camp: {
    name: "Pirate camp",
    fighters: 2,
    bulwarks: 0,
    sentinels: 0,
    titanium: 190,
    silicate: 140,
    isotope: 170,
    chance: 20,
    respawn: 9,
  },
  hideout: {
    name: "Pirate hideout",
    fighters: 2,
    bulwarks: 0,
    sentinels: 1,
    titanium: 360,
    silicate: 290,
    isotope: 350,
    chance: 25,
    respawn: 13,
  },
  stronghold: {
    name: "Pirate stronghold",
    fighters: 3,
    bulwarks: 0,
    sentinels: 2,
    titanium: 700,
    silicate: 580,
    isotope: 720,
    chance: 35,
    respawn: 23,
  },
  fortress: {
    name: "Pirate fortress",
    fighters: 7,
    bulwarks: 0,
    sentinels: 6,
    titanium: 1900,
    silicate: 1500,
    isotope: 2000,
    chance: 50,
    respawn: 35,
  },
  base: {
    name: "Pirate base",
    fighters: 14,
    sentinels: 9,
    bulwarks: 1,
    titanium: 3800,
    silicate: 3000,
    isotope: 4200,
    chance: 55,
    respawn: 40,
  },
  station: {
    name: "Pirate station",
    fighters: 16,
    sentinels: 10,
    bulwarks: 5,
    titanium: 7500,
    silicate: 6000,
    isotope: 8500,
    chance: 65,
    respawn: 45,
  },
  headquarters: {
    name: "Pirate headquarters",
    fighters: 70,
    sentinels: 58,
    bulwarks: 6,
    titanium: 15000,
    silicate: 13000,
    isotope: 17000,
    chance: 75,
    respawn: 50,
  },
  citadel: {
    name: "Pirate citadel",
    fighters: 100,
    sentinels: 66,
    bulwarks: 27,
    titanium: 33000,
    silicate: 28000,
    isotope: 39000,
    chance: 90,
    respawn: 60,
  },
};
export type Tier = keyof typeof pirates;
export function outpost(tier: Tier) {
  const { name, fighters, sentinels, bulwarks, titanium, silicate, isotope } = pirates[tier];
  return { name, fighters, sentinels, bulwarks, titanium, silicate, isotope, siteKind: "PIRATE" };
}
// Keep the tier when a defender falls, including pre-existing camps.
export function profile(name: string) {
  return Object.values(pirates).find((p) => p.name === name) ?? pirates.camp;
}
type Garrison = { fighters: number; sentinels: number; bulwarks?: number };
export function guards(site: Garrison) {
  return [
    { type: "FIGHTER", count: site.fighters },
    { type: "SENTINEL", count: site.sentinels },
    { type: "BULWARK", count: site.bulwarks ?? 0 },
  ].filter((s) => s.count);
}
type Battle = ReturnType<typeof resolveBattle>;
function destroyed(rows: Unit[], remaining: number[], spec: typeof liveSpec) {
  const value = empty();
  rows.forEach(({ type, count }, i) => {
    const hull = spec(type);
    if (!hull || type === "COLONY_SHIP") return;
    for (const k of materials) value[k] += (count - remaining[i]) * hull.cost[k];
  });
  return value;
}
export function debris(attackers: Unit[], defenders: Unit[], battle: Battle, spec = liveSpec) {
  const losses = destroyed(attackers, battle.attackerSurvivors, spec);
  const value = destroyed(defenders, battle.defenderSurvivors, spec);
  for (const k of materials) value[k] += losses[k];
  const stock = take(value, Math.min(30000, Math.floor(total(value) / 5)));
  return { replacement: total(losses), stock };
}
export const wreckMinimum = 1000;

// This exact calculation is used by dispatch previews, bots and settlement.
// Cargo from the outpost takes precedence. Large wrecks are never paid twice.
export function raidReturn(
  stock: Ore,
  attackers: Unit[],
  defenders: Unit[],
  battle: Battle,
  spec = liveSpec,
) {
  const { replacement, stock: scrap } = debris(attackers, defenders, battle, spec);
  const loot = battle.attackerWon ? take({ ...stock }, battle.cargo) : empty();
  const field = total(scrap) >= wreckMinimum ? scrap : undefined;
  const salvage = battle.attackerWon && !field ? take(scrap, battle.cargo - total(loot)) : empty();
  const cargo = { ...loot };
  for (const k of materials) cargo[k] += salvage[k];
  return { loot, salvage, cargo, field, replacement, profit: total(cargo) - replacement };
}

export function fighterPlan(site: Ore & Garrison, maximum = Infinity, spec = liveSpec) {
  const defenders = guards(site);
  const minimum = Math.max(1, Math.ceil(total(site) / spec("FIGHTER").capacity));
  // With a single hull type, losses cannot increase as more ships join a
  // winning fleet. Search by surviving cargo, including large citadels.
  const test = (n: number) => resolveBattle([{ type: "FIGHTER", count: n }], defenders, 0, spec);
  if (maximum < 1 || !Number.isFinite(minimum)) return;
  let low = Math.min(minimum, maximum),
    high = low;
  const ceiling = Math.min(minimum + 4096, maximum);
  while (high < ceiling && test(high).cargo < total(site)) high = Math.min(high * 2, ceiling);
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (test(mid).cargo >= total(site)) high = mid;
    else low = mid + 1;
  }
  const count = low;
  const battle = test(count);
  if (!battle.attackerWon || (battle.cargo < total(site) && count !== maximum)) return;
  const { replacement, profit, salvage } = raidReturn(
    site,
    [{ type: "FIGHTER", count }],
    defenders,
    battle,
    spec,
  );
  return {
    count,
    losses: count - battle.attackerSurvivors[0],
    replacement,
    profit,
    salvage: total(salvage),
  };
}
