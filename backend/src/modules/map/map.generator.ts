import { nextSite, separated } from "./galaxy";
import { SpaceObjectType, StellarClass } from "../../generated/prisma";
import { settledSlots, wildSlots } from "../mining/rules";
import { gameConfig, ships, rules } from "../../config/balance";

export type Point = { x: number; y: number };
export type Body = Point & {
  type: SpaceObjectType;
  name: string;
  titanium: number;
  silicate: number;
  isotope: number;
  buildings?: { type: string; level: number }[];
  ships?: { type: string; count: number }[];
};
export type SystemPlan = { star: Body; stellarClass: StellarClass; members: Body[] };
const roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
const starter = gameConfig.newPlayerSetup;
const buildings = [
  "TITANIUM_MINE",
  "SILICATE_MINE",
  "ISOTOPE_COLLECTOR",
  "SHIPYARD",
  "SHIELD_GENERATOR",
  "HOUSING_BLOCK",
  "GOVERNMENT_BUILDING",
  "STORAGE",
  "TRADING_HUB",
];
const zero = { titanium: 0, silicate: 0, isotope: 0 };

// Local deterministic stream. Resource rolls and placement never depend on database row order.
function stream(seed: string) {
  let state = 17;
  for (const char of seed) state = (Math.imul(state, 31) + char.charCodeAt(0)) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
export function asteroidSlots(center: Point, owners: number) {
  const random = stream("asteroids/" + center.x + "/" + center.y);
  return owners > 0
    ? settledSlots(random, gameConfig.asteroidsPerPlayer, owners)
    : wildSlots(random, rules.wildChance);
}
export function primary(center: Point, names: Set<string>) {
  const random = stream("star/" + center.x + "/" + center.y);
  const pick = (words: string) => {
    const parts = words.split(" ");
    return parts[Math.floor(random() * parts.length)];
  };
  const base =
    pick("Au Bel Cy Da El Fa Gal Hel Io Ka Ly Mer Nor Or Py Qu Riv Sol Tal Ul Ves Xan Yl Ze") +
    pick("ra la ve ne li ro ca ri me tha pe si va de") +
    pick("ia on is a us ar os um es ea ian ora");
  let name = base;
  for (let n = 2; names.has(name); n++) name = base + "-" + n;
  names.add(name);
  const roll = random();
  const stellarClass: StellarClass =
    roll < 0.4
      ? "YELLOW_DWARF"
      : roll < 0.7
        ? "RED_DWARF"
        : roll < 0.87
          ? "WHITE_STAR"
          : roll < 0.97
            ? "BLUE_GIANT"
            : "NEUTRON_STAR";
  return { star: { ...center, ...zero, type: SpaceObjectType.STAR, name }, stellarClass };
}

// A lightly developed neutral world is a local raid target. No ships or guns.
export function outpost(point: Point, name: string): Body {
  return {
    ...point,
    name,
    type: "PLANET",
    titanium: 1400,
    silicate: 960,
    isotope: 420,
    buildings: buildings.slice(0, 3).map((type) => ({ type, level: 1 })),
    ships: [],
  };
}

export function starterHome({ x, y }: Point): Body {
  return {
    x,
    y,
    type: "PLANET",
    name: "Home Planet",
    titanium: starter.titanium,
    silicate: starter.silicate,
    isotope: starter.isotope,
    buildings: Object.entries(starter.buildings).map(([type, level]) => ({ type, level })),
    ships: Object.entries(starter.ships).map(([type, count]) => ({ type, count })),
  };
}

export function generateSector(
  existing: (Point & { type?: string })[],
  ownerId: string,
  names = new Set<string>(),
  compact = false,
) {
  const origin = nextSite(existing);
  const random = stream(ownerId + "/" + origin.x + "/" + origin.y);
  const int = (n: number) => Math.floor(random() * n);
  const systems: SystemPlan[] = [];
  const deepSpace: Body[] = [];
  const used: Point[] = existing.filter((p) => Math.hypot(p.x - origin.x, p.y - origin.y) < 50);
  const clear = (p: Point) => used.every((q) => separated(p, q));
  const home = starterHome({ x: origin.x + 6, y: origin.y });
  const center = origin;
  const system: SystemPlan = { ...primary(center, names), members: [home] };
  systems.push(system);
  used.push(center, home);
  const planets = Math.min(8, Math.max(4, gameConfig.npcPlanetsPerPlayer));
  const rocks = asteroidSlots(center, 1);
  // Inclined orbits projected onto the integer coordinate grid. Reuse an orbit
  // at a different phase for richer systems and keep rocks on the outer belt.
  const phase = random() * Math.PI * 2;
  for (let i = 0; i < planets + rocks; i++) {
    const rock = i >= planets;
    const radius = rock ? 12 : 4 + 2 * ((i + 2) % 5);
    let point: Point | undefined;
    for (let j = 0; j < 320; j++) {
      const angle = phase + (i + j) * 2.399963;
      const r = j < 48 ? radius : 4 + int(9);
      const p = {
        x: center.x + Math.round(r * Math.cos(angle)),
        y: center.y + Math.round(0.8 * r * Math.sin(angle)),
      };
      if (clear(p)) {
        point = p;
        break;
      }
    }
    if (!point) throw new Error("Unable to place system member");
    used.push(point);
    system.members.push(
      rock
        ? {
            ...point,
            type: "ASTEROID",
            name: "Asteroid Field",
            titanium: 5000 + int(20000),
            silicate: 3000 + int(15000),
            isotope: 1000 + int(8000),
          }
        : i === 0
          ? outpost(point, "")
          : {
              ...point,
              type: "PLANET",
              name: "",
              titanium: 1000 + int(5000),
              silicate: 1000 + int(5000),
              isotope: 1000 + int(5000),
              buildings: buildings
                .filter(() => random() > 0.4)
                .map((type) => ({ type, level: 1 + int(10) })),
              ships: Object.keys(ships)
                .filter(() => random() > 0.6)
                .map((type) => ({ type, count: 1 + int(20) })),
            },
    );
  }
  const distance = (p: Point) => Math.hypot(p.x - center.x, (p.y - center.y) / 0.8);
  system.members
    .filter((p) => p.type === "PLANET")
    .sort((a, b) => distance(a) - distance(b))
    .forEach((p, i) => {
      if (p !== home) p.name = system.star.name + " " + roman[i];
    });
  // Regional rifts are created by the event worker in autonomous universes.
  const holes = compact
    ? gameConfig.blackHolesPerPlayer && int(4) === 0
      ? 1
      : 0
    : gameConfig.blackHolesPerPlayer;
  const total = holes + (compact ? 0 : gameConfig.wormholesPerPlayer);
  for (let i = 0; i < total; i++) {
    for (let j = 0; j < 160; j++) {
      const angle = random() * 2 * Math.PI;
      const p = {
        x: origin.x + Math.round(Math.cos(angle) * 18),
        y: origin.y + Math.round(Math.sin(angle) * 15),
      };
      if (!clear(p)) continue;
      used.push(p);
      const black = i < holes;
      deepSpace.push({
        ...p,
        ...zero,
        type: black ? "BLACK_HOLE" : "WORMHOLE",
        name: black ? "Black Hole" : "Wormhole",
      });
      break;
    }
  }
  return { home, systems, deepSpace };
}
