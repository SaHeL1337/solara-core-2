import { botsEnabled } from "../bots/universe";
import { prisma } from "../../lib/prisma";
import { lockGalaxy } from "../map/sector.service";

// Relative territory sizes. Small independent colonies near players make both siege timers reachable.
const commanders = [
  ["Nia Voss", 1],
  ["Ivo Renn", 1],
  ["Asha Fen", 1],
  ["Orin Tal", 2],
  ["Mara Keel", 3],
  ["Dax Holt", 5],
  ["Juno Vale", 8],
  ["Soren Pike", 13],
  ["Rhea Sol", 18],
  ["Kira Dain", 23],
  ["Tomas Vey", 29],
  ["Zara Oren", 34],
  ["Eli Tor", 40],
  ["Cass Arlen", 46],
] as const;
type World = { id: string; x: number; y: number; systemId: string | null };
const distance = (a: World, b: World) => Math.hypot(a.x - b.x, a.y - b.y);

export function distribute(worlds: World[], homes: World[], target: number) {
  const pool = [...worlds].sort(
    (a, b) => (a.systemId ?? a.id).localeCompare(b.systemId ?? b.id) || a.id.localeCompare(b.id),
  );
  // Sample proportionally across systems so inhabited space still contains neutral colonies.
  const n = Math.min(pool.length, target);
  const remaining = Array.from({ length: n }, (_, i) => pool[Math.floor(((i + 0.5) * pool.length) / n)]);
  const roster = commanders.slice(0, Math.min(n, commanders.length));
  let weight = roster.reduce((sum, [, w]) => sum + w, 0);
  return roster.map(([displayName, w], i) => {
    const count = Math.max(
      1,
      Math.min(remaining.length - (roster.length - i - 1), Math.round((remaining.length * w) / weight)),
    );
    weight -= w;
    const anchor = w === 1 && homes.length ? homes[i % homes.length] : remaining[0];
    remaining.sort((a, b) => distance(a, anchor) - distance(b, anchor));
    return { displayName, ids: remaining.splice(0, count).map((p) => p.id) };
  });
}

// One-time population pass. Re-running after a conquest must never restore defeated empires.
export async function seedNpcs() {
  if(botsEnabled())throw new Error("Legacy seeding is disabled for autonomous commanders.");
  return prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      if (await tx.user.count({ where: { isNpc: true } })) return [];
      // Prevent a launch or siege starting between target selection and reassignment.
      await tx.$executeRaw`LOCK TABLE "FleetMovement","Conquest","Planet" IN SHARE ROW EXCLUSIVE MODE`;
      const point = { id: true, x: true, y: true, systemId: true };
      const homes = (
        await tx.planet.findMany({
          where: { ownerId: { not: "SYSTEM" } },
          distinct: ["ownerId"],
          select: { spaceObject: { select: point } },
          orderBy: { id: "asc" },
        })
      ).map((p) => p.spaceObject);
      const worlds = await tx.spaceObject.findMany({
        where: {
          planet: { ownerId: "SYSTEM" },
          conquest: { isNot: { isActive: true } },
          incomingFleets: { none: { status: { not: "COMPLETED" } } },
          outgoingFleets: { none: { status: { not: "COMPLETED" } } },
        },
        select: point,
      });
      const plan = distribute(worlds, homes, Math.round((await tx.planet.count()) / 2));
      for (const { displayName, ids } of plan) {
        const id = "npc:" + displayName.toLowerCase().replace(" ", "-");
        await tx.user.create({
          data: {
            id,
            displayName,
            colonyLicenses: ids.length,
            isNpc: true,
            isSetupComplete: true,
            playerClass: "Commander",
          },
        });
        const assigned = await tx.planet.updateMany({
          where: { id: { in: ids }, ownerId: "SYSTEM" },
          data: { ownerId: id },
        });
        if (assigned.count !== ids.length) throw new Error("Planet ownership changed during allocation");
        await tx.scanReport.deleteMany({ where: { planetId: { in: ids } } });
      }
      return plan.map(({ displayName, ids }) => ({ displayName, planets: ids.length }));
    },
    { timeout: 30000 },
  );
}
