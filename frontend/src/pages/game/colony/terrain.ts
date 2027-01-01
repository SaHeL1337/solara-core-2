import type { PlanetType } from "@/lib/planets";

// Ground coordinates in the 800 × 300 painting, back to front. The industrial
// spine runs past the mines and warehouse, leaving the foreground for housing.
const buildings = [
  "SILICATE_MINE",
  "GOVERNMENT_BUILDING",
  "SHIELD_GENERATOR",
  "TITANIUM_MINE",
  "STORAGE",
  "ISOTOPE_COLLECTOR",
  "PLANETARY_DEFENSE",
  "HOUSING_BLOCK",
  "TRADING_HUB",
  "SHIPYARD",
] as const;
export type Site = (typeof buildings)[number];
export type Point = [number, number];
type Sites = [Point, Point, Point, Point, Point, Point, Point, Point, Point, Point];
const sites: Record<PlanetType, Sites> = {
  VOLCANIC: [
    [253, 99],
    [411, 84],
    [551, 105],
    [134, 142],
    [395, 163],
    [672, 139],
    [207, 230],
    [316, 248],
    [476, 253],
    [592, 226],
  ],
  VERDANT: [
    [261, 99],
    [393, 83],
    [539, 102],
    [140, 132],
    [387, 159],
    [666, 134],
    [212, 222],
    [312, 240],
    [470, 244],
    [589, 222],
  ],
  OCEAN: [
    [227, 91],
    [350, 75],
    [482, 92],
    [137, 129],
    [355, 145],
    [596, 123],
    [201, 205],
    [297, 218],
    [432, 220],
    [530, 202],
  ],
  ICE: [
    [260, 105],
    [420, 84],
    [568, 113],
    [144, 142],
    [394, 162],
    [678, 140],
    [218, 231],
    [317, 244],
    [477, 247],
    [593, 228],
  ],
  BANDED: [
    [248, 108],
    [392, 86],
    [524, 112],
    [132, 146],
    [395, 165],
    [663, 140],
    [210, 232],
    [312, 248],
    [474, 251],
    [585, 229],
  ],
  RINGED: [
    [272, 102],
    [413, 81],
    [546, 105],
    [156, 134],
    [389, 155],
    [662, 134],
    [223, 217],
    [315, 235],
    [470, 239],
    [580, 216],
  ],
};

export type Plot = {
  type: Site;
  x: number;
  y: number;
  name: string;
  level: number;
  maxLevel: number;
  stage: number;
  building: boolean;
  size: number;
  modelSize: number;
};

export function randomStream(seed: string) {
  let state = 17;
  for (const c of seed) state = Math.imul(state, 31) + c.charCodeAt(0);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function layout(type: PlanetType, id: string) {
  const random = randomStream(id);
  return buildings.map((key, i) => {
    const [x, y] = sites[type][i];
    return { type: key, x: x + Math.floor(random() * 9) - 4, y: y + Math.floor(random() * 7) - 3 };
  });
}

export type Freight = "titanium" | "silicate" | "isotope";
export type Route = { d: string; cargo?: Freight; length: number; stage?: number };
const shipments: Partial<Record<Site, Freight>> = {
  TITANIUM_MINE: "titanium",
  SILICATE_MINE: "silicate",
  ISOTOPE_COLLECTOR: "isotope",
};

function freightRoute(from: Plot, to: Plot, cargo: Freight): Route {
  // Each intake terminates under a different side of the warehouse. Start inside
  // the source so vehicles disappear into the buildings at the ends of the run.
  const sign = cargo === "isotope" ? -1 : 1;
  const x = from.x + sign * from.size * 0.28,
    y = from.y - from.size * 0.1;
  const u = to.x - sign * to.size * 0.26,
    v = to.y - to.size * (cargo === "silicate" ? 0.21 : 0.09);
  const dx = u - x,
    dy = v - y;
  const bend = cargo === "titanium" ? 19 : cargo === "isotope" ? -21 : 5;
  const d = `M${x},${y} C${x + dx * 0.32},${y + bend} ${u - dx * 0.29},${v - bend} ${u},${v}`;
  return { d, cargo, length: Math.hypot(dx, dy), stage: from.stage };
}

export function routes(plots: Plot[]) {
  const hub = plots.find((p) => p.type === "STORAGE" && p.level);
  const connected = new Set<Plot>();
  const links: Route[] = [];
  if (hub) {
    connected.add(hub);
    for (const p of plots) {
      const cargo = shipments[p.type];
      if (cargo && p.level) {
        connected.add(p);
        links.push(freightRoute(p, hub, cargo));
      }
    }
  }
  // Join the occupied districts to the supply network. Do not pave empty lots.
  if (!connected.size && plots.length) connected.add(plots[0]);
  while (connected.size < plots.length) {
    let best = Infinity,
      from = plots[0],
      to = plots[0];
    for (const a of connected)
      for (const b of plots) {
        if (connected.has(b)) continue;
        const dist = Math.hypot(a.x - b.x, (a.y - b.y) * 1.32);
        if (dist < best) {
          best = dist;
          from = a;
          to = b;
        }
      }
    connected.add(to);
    const dx = to.x - from.x,
      dy = to.y - from.y;
    // The main street runs past the entries on the near side of the town.
    // Push it out from under the roofs so it remains visible as they grow.
    if (from.y > 182 && to.y > 182) {
      links.push(frontStreet(from, to));
      continue;
    }
    const n = (from.x % 2 ? 1 : -1) * Math.min(18, best * 0.16);
    links.push({
      d: `M${from.x} ${from.y - 4} c${dx * 0.35 + n} ${dy * 0.25 + n} ${dx * 0.72 - n} ${dy * 0.8 - n} ${dx} ${dy}`,
      length: best,
    });
  }
  // Give the busy market a separate exit to the shipyard and the homes.
  const market = plots.find((p) => p.type === "TRADING_HUB");
  if (market) {
    for (const p of plots) {
      if (p.type !== "SHIPYARD" && p.type !== "HOUSING_BLOCK") continue;
      const street = frontStreet(p, market);
      if (!links.some((link) => link.d === street.d)) links.push(street);
    }
  }
  return links;
}

function frontStreet(a: Plot, b: Plot): Route {
  const [l, r] = a.x < b.x ? [a, b] : [b, a];
  const x = l.x + 12,
    y = l.y,
    u = r.x - 15,
    v = r.y;
  return {
    d: `M${x},${y} C${x + 24},${y + 28} ${u - 26},${v + 23} ${u},${v}`,
    length: Math.hypot(u - x, v - y),
  };
}
