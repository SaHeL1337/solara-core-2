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

// Allocate whole sectors in expanding rings. Leave a margin for the outermost orbit.
function sector(existing: Point[], compact: boolean) {
  for (let r = 0; ; r++) {
    for (let i = -r; i <= r; i++) {
      const sites =
        r === 0
          ? [[0, 0]]
          : [
              [r, i],
              [-r, i],
              ...(Math.abs(i) < r
                ? [
                    [i, r],
                    [i, -r],
                  ]
                : []),
            ];
      for (const [x, y] of sites) {
        // One system per registration in the trial. A 32-ly cell leaves a
        // four-unit gutter even for neighbouring outer orbits.
        if (compact) {
          const center = { x: 166 + x * 32, y: 255 + y * 32 };
          if (!existing.some((p) => Math.abs(p.x - center.x) < 16 && Math.abs(p.y - center.y) < 16))
            return center;
          continue;
        }
        const center = { x: 166 + x * 166, y: 255 + y * 142 };
        if (!existing.some((p) => Math.abs(p.x - center.x) < 83 && Math.abs(p.y - center.y) < 70))
          return center;
      }
    }
  }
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
  existing: Point[],
  ownerId: string,
  names = new Set<string>(),
  compact = false,
) {
  const origin = sector(existing, compact);
  const random = stream(ownerId + "/" + origin.x + "/" + origin.y);
  const int = (n: number) => Math.floor(random() * n);
  const systems: SystemPlan[] = [];
  const deepSpace: Body[] = [];
  const used: Point[] = [];
  const clear = (p: Point) =>
    used.every((q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) >= 4);
  const home = starterHome({ x: origin.x + 6, y: origin.y });
  const sites = [[0, 0]];
  if (!compact)
    for (let row = -2; row <= 2; row++)
      for (let col = -2; col <= 2; col++) {
        if (Math.abs(row) + Math.abs(col) <= 2 && (row || col)) sites.push([col, row]);
      }
  for (const [col, row] of sites) {
    const first = !row && !col;
    const center = first
      ? origin
      : {
          x: origin.x + col * 32 + (row % 2) * 8 + int(5) - 2,
          y: origin.y + row * 27 + int(5) - 2,
        };
    const system: SystemPlan = { ...primary(center, names), members: [] };
    systems.push(system);
    used.push(center);
    if (first) {
      system.members.push(home);
      used.push(home);
    }
    const planets = first ? Math.min(8, gameConfig.npcPlanetsPerPlayer) : 1 + int(9);
    const rocks = asteroidSlots(center, first ? 1 : 0);
    // Inclined orbits projected onto the integer coordinate grid. Reuse an orbit
    // at a different phase for richer systems and keep rocks on the outer belt.
    const phase = random() * Math.PI * 2;
    for (let i = 0; i < planets + rocks; i++) {
      const rock = i >= planets;
      const radius = rock ? 12 : 4 + 2 * ((i + (first ? 2 : 0)) % 5);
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
  }
  if (compact) {
    // Natural rifts open via the ordinary regional event worker. Scatter a few
    // black holes in the gaps, keeping the neighbouring starter cells free.
    if (gameConfig.blackHolesPerPlayer && int(4) === 0) {
      const point = { x: origin.x + 14, y: origin.y + 14 };
      if (clear(point))
        deepSpace.push({ ...point, ...zero, type: "BLACK_HOLE", name: "Black Hole" });
    }
    return { home, systems, deepSpace };
  }
  const holes = gameConfig.blackHolesPerPlayer;
  for (let i = 0; i < holes + gameConfig.wormholesPerPlayer; i++) {
    let placed = false;
    for (let j = 0; j < 1000; j++) {
      const p = { x: origin.x + int(139) - 69, y: origin.y + int(115) - 57 };
      if (
        !clear(p) ||
        systems.some(({ star }) => Math.hypot(p.x - star.x, (p.y - star.y) / 0.8) < 16)
      )
        continue;
      used.push(p);
      deepSpace.push({
        ...p,
        ...zero,
        type: i < holes ? "BLACK_HOLE" : "WORMHOLE",
        name: i < holes ? "Black Hole" : "Wormhole",
      });
      placed = true;
      break;
    }
    if (!placed) throw new Error("Unable to place deep-space object");
  }
  return { home, systems, deepSpace };
}
