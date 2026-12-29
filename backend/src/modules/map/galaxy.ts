import type { Point } from "./map.generator";

// Distances here describe the projected orbits. Travel still uses the real x,y.
export const core = { x: 166, y: 255 };
export const radius = (a: Point, b: Point) => Math.hypot(a.x - b.x, (a.y - b.y) / 0.8);
export const separated = (a: Point, b: Point) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) >= 4;

// Traverse an expanding spiral from the inside out. The same candidate stream
// lets an existing galaxy grow at its edges without moving occupied coordinates.
export function* starSites(): Generator<Point> {
  let state = 0x31a793;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  yield core;
  for (let i = 0; ; i++) {
    const arm = ((i % 3) * Math.PI * 2) / 3;
    const r = 30 + 0.09 * i + 28 * rand();
    const scatter = (rand() + rand() + rand() - 1.5) * (29 + r * 0.028);
    const a = arm + 0.7 - 5.8 * Math.log1p(r / 245) + scatter / r;
    const distance = r + (rand() + rand() + rand() - 1.5) * 33;
    yield {
      x: core.x + Math.round(Math.cos(a) * distance),
      y: core.y + Math.round(Math.sin(a) * distance * 0.8),
    };
  }
}

export function nextSite(objects: (Point & { type?: string })[]) {
  // Coarse spatial buckets keep testing candidates local on larger maps.
  const cells = new Map<string, typeof objects>();
  const cell = (n: number) => Math.floor(n / 32);
  for (const p of objects) {
    const key = cell(p.x) + "," + cell(p.y);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(p);
  }
  outer: for (const site of starSites()) {
    for (let i = cell(site.x) - 1; i <= cell(site.x) + 1; i++)
      for (let j = cell(site.y) - 1; j <= cell(site.y) + 1; j++)
        if (
          cells
            .get(i + "," + j)
            ?.some((p) => radius(site, p) < (p.type === "STAR" || !p.type ? 32 : 20))
        )
          continue outer;
    return site;
  }
  throw Error("No free star site");
}

export function homeLimit(star: Point) {
  return (star.x + star.y) % 2 === 0 ? 2 : 3;
}
