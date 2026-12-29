import { grantFinds, type Find } from "../frontier/finds";
import { storageLimit } from "../resources/storage";
import { prisma } from "../../lib/prisma";
import type { CommandTx } from "../../lib/command";
import { buildings, ships as shipTypes } from "../../config/balance";
import { baseStorage, getBuildingConfig } from "../buildings/buildings.config.service";
import { planetProduction, productionOwner } from "../resources/production";
import { materials } from "../mining/rules";
import { saveStocks } from "../empire/holdings";

type Completions = Map<string, Map<string, number>>;
type Summary = {
  planet: { id: string; name: string; x: number; y: number };
  items: ({ name: string; level: number } | { name: string; quantity: number })[];
};

// Only report queues that became idle. Coalesce simultaneous empire orders by
// owner, and leave unattended production to the automation overview.
async function reportQueues(tx: CommandTx, kind: "buildings" | "ships", idle: Completions) {
  if (!idle.size) return;
  const construction = kind === "buildings";
  const planets = await tx.planet.findMany({
    where: {
      id: { in: [...idle.keys()] },
      ownerId: { not: "SYSTEM" },
      owner: { isNpc: false },
      ...(construction ? { autoBuild: false } : { autoShips: false }),
    },
    select: {
      ownerId: true,
      spaceObject: { select: { id: true, name: true, x: true, y: true } },
    },
    orderBy: { id: "asc" },
  });
  const groups = new Map<string, Summary[]>();
  for (const { ownerId, spaceObject: planet } of planets) {
    const items = [...idle.get(planet.id)!].map(([type, value]) =>
      construction
        ? { name: buildings[type as keyof typeof buildings]?.name ?? type, level: value }
        : { name: shipTypes[type as keyof typeof shipTypes]?.name ?? type, quantity: value },
    );
    if (!groups.has(ownerId)) groups.set(ownerId, []);
    groups.get(ownerId)!.push({ planet, items });
  }
  if (!groups.size) return;
  await tx.message.createMany({
    data: [...groups].map(([recipientId, [first, ...more]]) => ({
      recipientId,
      senderId: "0",
      category: "SYSTEM" as const,
      tags: ["progress", kind],
      title: (construction ? "Construction complete" : "Shipyard orders complete") +
        " · " + (more.length ? (more.length + 1) + " planets" : first.planet.name),
      body: JSON.stringify({ type: "QUEUE_COMPLETE", kind, ...first, more }),
    })),
  });
}

// Limit lock duration even if a large empire places thousands of orders at once.
// Re-read due orders after locking their planets. Another worker, a siege or
// a takeover may have changed the queue since the initial scan.
const batch = 200;
export async function finishBuildings(now = new Date()) {
  const due = await prisma.$queryRaw<
    { id: string }[]
  >`SELECT DISTINCT "planetId" AS id FROM "BuildingQueue"
 WHERE status IN ('PENDING','BUILDING') AND "finishedAt"<=${now} ORDER BY id`;
  for (let start = 0; start < due.length; start += batch) {
    const ids = due.slice(start, start + batch).map((r) => r.id);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT p.id FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id WHERE p.id=ANY(${ids}::text[]) ORDER BY p.id FOR UPDATE OF p,s`;
      const planets = await tx.planet.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          ownerId: true,
          storageCapacity: true,
          marketRoom: true,
          owner: productionOwner,
          spaceObject: {
            select: { titanium: true, silicate: true, isotope: true, updatedAt: true },
          },
          buildings: { select: { type: true, level: true } },
          queue: {
            where: { status: { in: ["PENDING", "BUILDING"] } },
            orderBy: { position: "asc" },
          },
        },
      });
      const finds:Find[]=[];
      const stocks = [],
        levels = [],
        capacity = [],
        completed: string[] = [],
        promoted: string[] = [];
      const idle: Completions = new Map();
      for (const p of planets) {
        const changes = new Map<string, number>();
        let housing = 0,
          storage = 0;
        for (const q of p.queue) {
          // The schedule is fixed at purchase. Catch up overdue levels in
          // order after downtime, then start only the first uncompleted job.
          if (q.finishedAt > now) {
            if (q.status === "PENDING") promoted.push(q.id);
            break;
          }
          const { buildingType: type, targetLevel: level } = q;
          changes.set(type, level);
          completed.push(q.id);
          if ([3,6,9].includes(level)) finds.push({planetId:p.id,ownerId:p.ownerId,type,level});
          if (type === "HOUSING_BLOCK" || type === "STORAGE") {
            const config = getBuildingConfig(type, level, level);
            if (type === "HOUSING_BLOCK") housing += config.productionIncrease;
            // Some seeded colonies started with storage levels but only the
            // base capacity. Catch up on upgrade without reducing any bonus.
            else
              storage = Math.max(
                storage + config.productionIncrease,
                baseStorage + config.production - p.storageCapacity,
              );
          }
        }
        if (changes.size && p.queue.every((q) => q.finishedAt <= now)) idle.set(p.id, changes);
        if (housing || storage) capacity.push({ id: p.id, housing, storage });
        for (const [type, level] of changes) levels.push({ id: p.id, type, level });
        if (
          storage ||
          ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"].some((k) => changes.has(k))
        ) {
          const s = p.spaceObject;
          if (+s.updatedAt >= +now) continue;
          const { production } = planetProduction(p.buildings, p.owner);
          const hours = (+now - +s.updatedAt) / 3600000;
          for (const k of materials)
            s[k] = Math.max(
              s[k],
              Math.min(storageLimit(p,k), Math.floor(s[k] + hours * production[k])),
            );
          stocks.push({ id: p.id, ...s });
        }
      }
      if (!completed.length) return;
      await saveStocks(tx, stocks, now);
      await tx.$executeRaw`INSERT INTO "PlanetBuilding" (id,"planetId",type,level)
       SELECT gen_random_uuid()::text,r.id,r.type,r.level FROM jsonb_to_recordset(${JSON.stringify(levels)}::jsonb) r(id text,type text,level int)
       ON CONFLICT ("planetId",type) DO UPDATE SET level=EXCLUDED.level`;
      if (capacity.length)
        await tx.$executeRaw`UPDATE "Planet" p SET "populationCapacity"=p."populationCapacity"+c.housing,
       population=p.population+c.housing,"storageCapacity"=p."storageCapacity"+c.storage
       FROM jsonb_to_recordset(${JSON.stringify(capacity)}::jsonb) c(id text,housing int,storage int) WHERE p.id=c.id`;
      await tx.buildingQueue.updateMany({
        where: { id: { in: completed } },
        data: { status: "COMPLETED" },
      });
      if (promoted.length)
        await tx.buildingQueue.updateMany({
          where: { id: { in: promoted } },
          data: { status: "BUILDING" },
        });
      await grantFinds(tx,finds);
      await reportQueues(tx, "buildings", idle);
    });
  }
}

export async function finishShips(now = new Date()) {
  const due = await prisma.$queryRaw<{ id: string }[]>`
   SELECT DISTINCT "planetId" AS id FROM "ShipQueue" WHERE status='BUILDING' AND "pausedAt" IS NULL
   AND "startedAt" + "durationSec" * interval '1 second' <= ${now} ORDER BY id`;
  for (let start = 0; start < due.length; start += batch) {
    const ids = due.slice(start, start + batch).map((r) => r.id);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
      const orders = await tx.shipQueue.findMany({
        where: { planetId: { in: ids }, status: { in: ["BUILDING", "PENDING"] } },
        orderBy: [{ planetId: "asc" }, { position: "asc" }],
      });
      const updates = [],
        ships = [];
      const nextStart = new Map<string, number>();
      for (const q of orders) {
        const at = q.status === "BUILDING" ? q.startedAt?.getTime() : nextStart.get(q.planetId);
        if (at === undefined || q.pausedAt || q.durationSec <= 0) continue;
        nextStart.delete(q.planetId);
        const n = Math.min(
          q.quantity - q.completedCount,
          Math.max(0, Math.floor((+now - at) / (q.durationSec * 1000))),
        );
        const complete = n + q.completedCount === q.quantity;
        const next = at + n * q.durationSec * 1000;
        if (n > 0) ships.push({ id: q.planetId, type: q.shipType, n });
        if (complete) nextStart.set(q.planetId, next);
        if (n || q.status === "PENDING")
          updates.push({
            id: q.id,
            count: q.completedCount + n,
            complete,
            started: new Date(complete ? at : next),
          });
      }
      if (ships.length)
        await tx.$executeRaw`INSERT INTO "PlanetShip" (id,"planetId",type,count)
       SELECT gen_random_uuid()::text,s.id,s.type,sum(s.n)::int FROM jsonb_to_recordset(${JSON.stringify(ships)}::jsonb) s(id text,type text,n int) GROUP BY s.id,s.type
       ON CONFLICT ("planetId",type) DO UPDATE SET count="PlanetShip".count+EXCLUDED.count`;
      if (updates.length)
        await tx.$executeRaw`UPDATE "ShipQueue" q SET "completedCount"=u.count,
       status=(CASE WHEN u.complete THEN 'COMPLETED' ELSE 'BUILDING' END)::"QueueStatus","startedAt"=u.started
       FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) u(id text,count int,complete boolean,started timestamp) WHERE q.id=u.id`;
      // An unconsumed start time means the final batch completed without a successor.
      const idle: Completions = new Map();
      for (const q of orders) {
        if (!nextStart.has(q.planetId)) continue;
        if (!idle.has(q.planetId)) idle.set(q.planetId, new Map());
        const counts = idle.get(q.planetId)!;
        counts.set(q.shipType, (counts.get(q.shipType) ?? 0) + q.quantity);
      }
      await reportQueues(tx, "ships", idle);
    });
  }
}
