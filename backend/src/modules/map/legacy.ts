import { randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma";
import { primary, type Point } from "./map.generator";
import { lockGalaxy } from "./sector.service";

type Member = Point & { id: string };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// Partition pre-existing planets into small neighbourhoods without changing
// any names, fleet endpoints, production timestamps or resource balances.
function partition(planets: Member[]): Member[][] {
  if (!planets.length) return [];
  const extent = (axis: "x" | "y") => {
    const values = planets.map((p) => p[axis]);
    return Math.max(...values) - Math.min(...values);
  };
  const axis = extent("x") >= extent("y") ? "x" : "y";
  if (planets.length <= 9 && extent(axis) <= 22) return [planets];
  planets.sort((a, b) => a[axis] - b[axis]);
  const mid = Math.floor(planets.length / 2);
  return [...partition(planets.slice(0, mid)), ...partition(planets.slice(mid))];
}

function findGap(group: Member[], occupied: Set<string>, stars: Point[]) {
  const mean = (axis: "x" | "y") =>
    Math.round(group.reduce((sum, p) => sum + p[axis], 0) / group.length);
  const x = mean("x"),
    y = mean("y");
  let best: Point | undefined;
  let score = -Infinity;
  for (let r = 1; r <= 10 || !best; r++) {
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const p = { x: x + i, y: y + j };
        if (occupied.has(p.x + "," + p.y)) continue;
        let clearance = 4;
        for (let dx = -3; dx <= 3; dx++)
          for (let dy = -3; dy <= 3; dy++) {
            if (occupied.has(p.x + dx + "," + (p.y + dy)))
              clearance = Math.min(clearance, Math.hypot(dx, dy));
          }
        const rating =
          clearance * 6 - Math.hypot(i, j) + Math.min(11, ...stars.map((s) => distance(p, s))) * 2;
        if (rating > score) {
          best = p;
          score = rating;
        }
      }
  }
  if (!best) throw new Error("Missing star position");
  return best;
}

export async function indexLegacySystems(tx: Prisma.TransactionClient) {
  await lockGalaxy(tx);
  const objects = await tx.spaceObject.findMany({
    select: { id: true, name: true, x: true, y: true, type: true, systemId: true },
    orderBy: { id: "asc" },
  });
  const groups = partition(objects.filter((o) => o.type === "PLANET" && !o.systemId));
  if (!groups.length) return 0;
  const occupied = new Set(objects.map((o) => o.x + "," + o.y));
  const names = new Set(objects.filter((o) => o.type === "STAR").map((o) => o.name));
  const stars = objects.filter((o) => o.type === "STAR").map(({ x, y }) => ({ x, y }));
  const plans = groups.map((members) => {
    const center = findGap(members, occupied, stars);
    occupied.add(center.x + "," + center.y);
    stars.push(center);
    return { ...primary(center, names), id: randomUUID(), members };
  });
  for (const rock of objects.filter((o) => o.type === "ASTEROID" && !o.systemId)) {
    const nearest = plans.reduce((a, b) => (distance(a.star, rock) < distance(b.star, rock) ? a : b));
    if (distance(nearest.star, rock) <= 15) nearest.members.push(rock);
  }
  await tx.spaceObject.createMany({ data: plans.map((p) => ({ ...p.star, id: p.id })) });
  await tx.solarSystem.createMany({
    data: plans.map(({ id, stellarClass }) => ({ id, stellarClass, legacy: true })),
  });
  for (const plan of plans) {
    await tx.spaceObject.updateMany({
      where: { id: { in: plan.members.map((m) => m.id) } },
      data: { systemId: plan.id },
    });
  }
  return plans.length;
}
