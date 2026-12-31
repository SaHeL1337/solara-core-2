import { resolveBattle, type Unit } from "../combat/engine";
import { equipment, minute, split } from "../mining/rules";
import { spec } from "../rifts/rules";
import { regions } from "./regions";

export const routes = [
  {
    id: "RECON",
    name: "Recon",
    minutes: 15,
    risk: "Low",
    tech: "",
    scouts: 1,
    miners: 0,
    escort: 0,
    yield: 1,
  },
  {
    id: "STANDARD",
    name: "Expedition",
    minutes: 45,
    risk: "Moderate",
    tech: "PROSPECTING",
    scouts: 2,
    miners: 6,
    escort: 3,
    yield: 3,
  },
  {
    id: "DEEP",
    name: "Deep dive",
    minutes: 120,
    risk: "High",
    tech: "DEEP_MINING",
    scouts: 4,
    miners: 18,
    escort: 10,
    yield: 8,
  },
];
export type Route = (typeof routes)[number];
export const limitFor = (tech: string[]) =>
  1 + Number(tech.includes("ANALYSIS")) + Number(tech.includes("LOGISTICS"));
export const conditions = {
  Stable: "Calm currents reduce danger.",
  "Mineral-rich": "Dense dust clouds boost recovery by 35%.",
  Ancient: "More archives and a better chance of rare finds.",
  Hostile: "More pirate patrols. Escorts help.",
  Unstable: "More time distortions and gravity hazards.",
};
export function weather(target: string, now: number) {
  const block = 240 * minute;
  const period = Math.floor(now / block);
  let seed = 0;
  for (const c of target) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  const keys = Object.keys(conditions) as (keyof typeof conditions)[];
  const condition = keys[(seed + period * (1 + (seed % 4))) % keys.length];
  return { condition, hint: conditions[condition], changes: (period + 1) * block };
}
export const roles = [
  "SCANNER",
  "MINER",
  "EXCAVATOR",
  "FIGHTER",
  "SENTINEL",
  "BATTLESHIP",
  "BULWARK",
  "DREADNOUGHT",
];
export function suggest(route: Route, home: Record<string, number>, stage: number) {
  const ships: Record<string, number> = {};
  const add = (type: string, n: number) => {
    const count = Math.min(n, home[type] ?? 0);
    if (count) ships[type] = count;
    return count;
  };
  if (!add("SCANNER", route.scouts)) return ships;
  const demand = Math.ceil(route.miners * regions[stage].ore);
  const excavators = add("EXCAVATOR", Math.floor(demand / 5));
  add("MINER", demand - 5 * excavators);
  // Use common escorts first. Substitute specialist hulls only when
  // stationed and eligible, without sending an entire defensive garrison.
  let needed = route.escort * spec("FIGHTER").offense;
  for (const type of ["FIGHTER", "BATTLESHIP", "DREADNOUGHT", "BULWARK", "SENTINEL"]) {
    if (needed <= 0) break;
    const power = spec(type).offense;
    needed -= add(type, Math.ceil(needed / power)) * power;
  }
  return ships;
}

export type Manifest = ReturnType<typeof manifest>;
export function manifest(
  route: Route,
  target: string,
  now: number,
  tech: string[],
  playerClass: string | null,
  stage: number,
) {
  const { condition } = weather(target, now);
  const rigs = equipment(tech, playerClass);
  return {
    mode: route.id,
    condition,
    playerClass,
    stage,
    miner: rigs.MINER.capacity,
    excavator: rigs.EXCAVATOR.capacity,
  };
}

export function cargo(n: number, weights = [45, 33, 22]) {
  const [titanium, silicate, isotope] = split(n, weights);
  return { titanium, silicate, isotope };
}

export const podCapacity = (stage: number) => Math.ceil(280 * regions[stage].ore);

// A survey pod can retrieve a sample even on a solo flight. Recovery from
// large finds is limited by the actual surviving holds, then by the site.
export function encounter(m: Manifest, units: Unit[], random = Math.random) {
  const route = routes.find((r) => r.id === m.mode)!;
  const depth = routes.indexOf(route);
  const count = (type: string) => units.find((s) => s.type === type)?.count ?? 0;
  const scouting = Math.min(1, (count("SCANNER") - 1) / 4);
  const ancient = m.condition === "Ancient",
    unstable = m.condition === "Unstable";
  const danger =
    [0.07, 0.2, 0.34][depth] * (1 - 0.35 * scouting) * (m.condition === "Stable" ? 0.5 : 1);
  const ambush = danger * (m.condition === "Hostile" ? 1 : 0.45);
  const hazard = danger * (unstable ? 0.65 : 0.25);
  const delay = danger * (unstable ? 0.75 : 0.3);
  const rare = [0.005, 0.014, 0.028][depth] * (ancient ? 2 : 1) * (1 + scouting * 0.5);
  const roll = random();
  const scale = route.yield * regions[m.stage].ore;
  const fluxBase = Math.ceil([1, 3, 5][depth] * (1 + m.stage * 0.35));
  let flux = 0,
    title = "",
    story = "",
    extraMinutes = 0,
    exceptional = false,
    belt = false,
    richness = 1;
  const losses: Unit[] = [];
  // Retreat before losing the last probe. At most 10% (rounded up, max
  // three ships) can be lost, even against overwhelming pirate strength.
  const budget = Math.min(3, Math.ceil(units.reduce((s, u) => s + u.count, 0) / 10));
  function retreat(candidates: Unit[]) {
    let room = budget;
    for (const c of candidates) {
      const n = Math.min(room, c.count, count(c.type) - Number(c.type === "SCANNER"));
      if (n <= 0) continue;
      room -= n;
      if (m.playerClass !== "Bastion" || random() >= 0.5) losses.push({ type: c.type, count: n });
    }
  }
  if (roll < rare) {
    title = "Ancient vault";
    story = "The crew deciphered a sealed vault beyond the photon ring.";
    flux = fluxBase * (4 + Math.floor(random() * 4));
    richness = 3;
    exceptional = true;
  } else if (roll < rare + ambush) {
    const enemies = [{ type: "FIGHTER", count: [1, 2, 6][depth] }];
    if (depth > 0) enemies.push({ type: "SENTINEL", count: depth === 1 ? 1 : 4 });
    const battle = resolveBattle(units, enemies, 0, (type) => {
      const s = spec(type);
      return m.playerClass === "Commander" ? { ...s, offense: s.offense * 1.2 } : s;
    });
    const won = battle.attackerWon;
    title = won ? "Pirate ambush repelled" : "Pirate ambush";
    story = won
      ? "The escort broke through the blockade and salvaged the raiders’ holds."
      : "The crew escaped through a gap in the blockade with a sample.";
    retreat(
      units
        .map((u, i) => ({ type: u.type, count: u.count - battle.attackerSurvivors[i] }))
        .sort((a, b) => spec(a.type).cost.titanium - spec(b.type).cost.titanium),
    );
    richness = won ? 1.6 : 0.16;
    if (won) flux = fluxBase;
  } else if (roll < rare + ambush + hazard) {
    title = "Tidal shear";
    story = "A gravity wave forced the formation to scatter and regroup.";
    richness = 0.25;
    retreat(
      units
        .map(({ type, count }) => ({ type, count }))
        .sort((a, b) => spec(a.type).cost.titanium - spec(b.type).cost.titanium),
    );
  } else if (roll < rare + ambush + hazard + delay) {
    extraMinutes = [5, 12, 25][depth];
    title = "Time distortion";
    story = "A looping current added " + extraMinutes + " minutes to the return flight.";
  } else {
    // Belt chances among peaceful finds are 5%, 14% and 22%.
    const find = random();
    if (find < (ancient ? 0.46 : 0.23) + 0.08 * scouting) {
      title = "Research archive";
      story = "Fragments of a lost star chart were converted into Flux.";
      flux = fluxBase + Math.floor(random() * (depth + 1));
      richness = 0.35;
    } else if (find < 0.63) {
      title = "Abandoned mining station";
      story = "Automated loaders were still tending the station’s ore bins.";
      richness = 1.65;
    } else if (find < [0.8, 0.78, 0.73][depth]) {
      title = "Derelict convoy";
      story = "The crew stripped intact couplings and isotope tanks from a silent convoy.";
      richness = 1.25;
    } else if (find < [0.85, 0.92, 0.95][depth]) {
      title = "Uncharted belt";
      story = "A trail of fine dust revealed a hidden deposit.";
      belt = true;
      richness = 0.55;
    } else {
      title = "Quiet orbit";
      story =
        "The instruments picked up only background radiation. The crew collected a dust sample.";
      richness = 0.22;
    }
  }
  const left = (type: string) => count(type) - (losses.find((l) => l.type === type)?.count ?? 0);
  const capacity = podCapacity(m.stage) + left("MINER") * m.miner + left("EXCAVATOR") * m.excavator;
  const recovery =
    (m.playerClass === "Harvester" ? 1.15 : 1) * (m.condition === "Mineral-rich" ? 1.35 : 1);
  const ore = Math.min(capacity, Math.round((220 + random() * 150) * scale * richness * recovery));
  return {
    title,
    story,
    flux,
    losses,
    belt,
    exceptional,
    extraMinutes,
    stock: cargo(ore, title === "Derelict convoy" ? [28, 30, 42] : undefined),
  };
}
