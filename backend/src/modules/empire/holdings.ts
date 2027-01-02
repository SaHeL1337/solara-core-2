import { storageLimit } from "../resources/storage";
import { Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { planetProduction, productionOwner } from "../resources/production";
import { materials, type Ore } from "../mining/rules";
import { quote } from "../trading/quote";

export type Counts = Record<string, number>;
type Holding = Ore & {
  id: string;
  name: string;
  x: number;
  y: number;
  planetType: string;
  population: number;
  populationCapacity: number;
  storageCapacity: number;
  marketRoom: Partial<Ore>;
  updatedAt: Date;
  freightRole: string;
  freightGroup: string | null;
  freightStatus: string | null;
  planId: string | null;
  autoShips: boolean;
  autoBuild: boolean;
  tagIds: string[];
  buildings: Counts;
  home: Counts;
  away: Counts;
  pending: Counts;
  construction: { type: string; level: number; position: number; finish: number }[];
  yard: string | null;
  yardPosition: number;
  yardFinish: number | null;
  siege: boolean;
  incoming: number;
  used: number;
};
export type Tx = Prisma.TransactionClient;

// Lock in the same order as trading. Neither a capture nor a competing order
// can change the resources, population or queues used by this batch.
export async function lockHoldings(tx: Tx, userId: string, ids: string[]) {
  const locked = await tx.$queryRaw<
    { id: string }[]
  >`SELECT p.id FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id WHERE p."ownerId"=${userId} AND p.id=ANY(${ids}::text[]) ORDER BY p.id FOR UPDATE OF p,s`;
  if (locked.length !== ids.length)
    throw new Error("Planet selection changed. Refresh your empire.");
}

// Aggregate children independently so fleet counts never multiply by queue length.
// All projections share one time and use the same production formula as single orders.
export async function holdings(userId: string, tx: Tx = prisma, ids?: string[], now = new Date()) {
  const owner = await tx.user.findUniqueOrThrow({ where: { id: userId }, ...productionOwner });
  const rows = await tx.$queryRaw<Holding[]>`
    SELECT p.id,p."planetType"::text,p.population,p."populationCapacity",p."storageCapacity",p."marketRoom",
      p."freightRole",p."freightGroup",
      CASE WHEN p."freightStatus" LIKE 'Sent to %' THEN COALESCE((
        SELECT 'Sent to ' || COALESCE(dest.name, f.destination)
        FROM "Freight" f LEFT JOIN "SpaceObject" dest ON dest.id=f."destinationId"
        WHERE f."originId"=p.id AND f."userId"=p."ownerId" AND f.automatic AND f."dueAt" IS NOT NULL
        ORDER BY f."launchedAt" DESC, f.id LIMIT 1
      ), p."freightStatus") ELSE p."freightStatus" END AS "freightStatus",
      p."planId",p."autoBuild",p."autoShips",s.name,s.x,s.y,s.titanium,s.silicate,s.isotope,s."updatedAt",
      ARRAY(SELECT t."B" FROM "_PlanetTags" t WHERE t."A"=p.id) AS "tagIds",
      COALESCE((SELECT jsonb_object_agg(b.type,b.level) FROM "PlanetBuilding" b WHERE b."planetId"=p.id),'{}') buildings,
      COALESCE((SELECT jsonb_object_agg(h.type,h.count) FROM "PlanetShip" h WHERE h."planetId"=p.id),'{}') home,
      COALESCE((SELECT jsonb_object_agg(a.type,a.n) FROM (SELECT h.type,sum(h.count) n FROM "FleetMovement" f JOIN "FleetShip" h ON h."fleetMovementId"=f.id
        WHERE f."originId"=p.id AND f.status <> 'COMPLETED' AND f."userId"=p."ownerId" GROUP BY h.type) a),'{}') away,
      COALESCE((SELECT jsonb_object_agg(a.type,a.n) FROM (SELECT q."shipType" type,sum(q.quantity-q."completedCount") n FROM "ShipQueue" q WHERE q."planetId"=p.id AND q.status <> 'COMPLETED' GROUP BY q."shipType") a),'{}') pending,
      (SELECT CASE WHEN bool_or(q."pausedAt" IS NOT NULL) THEN NULL ELSE
        extract(epoch FROM max(q."startedAt")) * 1000 +
        sum(q."durationSec"::bigint * (q.quantity - q."completedCount")) * 1000 END
        FROM "ShipQueue" q WHERE q."planetId"=p.id AND q.status <> 'COMPLETED')::float8 "yardFinish",
      (SELECT q."shipType" FROM "ShipQueue" q WHERE q."planetId"=p.id AND q.status <> 'COMPLETED' ORDER BY q.position LIMIT 1) yard,
      COALESCE((SELECT max(q.position) FROM "ShipQueue" q WHERE q."planetId"=p.id AND q.status <> 'COMPLETED'),-1) "yardPosition",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('type',b."buildingType",'level',b."targetLevel",'finish',extract(epoch FROM b."finishedAt")*1000,'position',b.position) ORDER BY b.position) FROM "BuildingQueue" b WHERE b."planetId"=p.id AND b.status <> 'COMPLETED'),'[]') construction,
      EXISTS(SELECT 1 FROM "Conquest" c WHERE c."spaceObjectId"=p.id AND c."isActive") siege,
      (SELECT count(*)::int FROM "FleetMovement" f WHERE f."targetId"=p.id AND f."targetOwner"=p."ownerId" AND f."userId"<>p."ownerId" AND f.status IN ('EN_ROUTE','OPERATING') AND f."missionType" IN ('ATTACK','CONQUER','HOLD','SCAN')
         AND (f."missionType"='SCAN' OR f."siegeId" IS NOT DISTINCT FROM
           (SELECT c.id FROM "Conquest" c WHERE c."spaceObjectId"=p.id AND c."isActive"))) +
      (SELECT count(*)::int FROM "RiftRaid" r WHERE r."ownerId"=p."ownerId" AND r."targetId"=p.id AND r.result IS NULL) incoming,
      COALESCE((SELECT sum(t."fluxGained")::int FROM "FluxTrade" t WHERE t."planetId"=p.id AND t."completesAt">${now}),0) used
    FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id
    WHERE p."ownerId"=${userId} ${ids ? Prisma.sql`AND p.id=ANY(${ids}::text[])` : Prisma.empty}
    ORDER BY p.id`;
  return {
    owner,
    rows: rows.map((p) => {
      const levels = Object.entries(p.buildings).map(([type, level]) => ({ type, level }));
      const { production } = planetProduction(levels, owner);
      let fill = Infinity,
        storage = 0;
      for (const k of materials) {
        p[k] = Math.max(
          p[k],
          Math.min(
            storageLimit(p, k),
            Math.floor(p[k] + (production[k] * Math.max(0, +now - +p.updatedAt)) / 3600000),
          ),
        );
        if (production[k])
          fill = Math.min(fill, (Math.max(0, storageLimit(p, k) - p[k]) * 3600) / production[k]);
        storage = Math.max(
          storage,
          (p[k] + (p.marketRoom[k] ?? 0)) / Math.max(1, p.storageCapacity),
        );
      }
      const hub = quote(levels, p, p.used);
      return {
        ...p,
        fastFreight: owner.researchedNodes.some((n) => n.nodeId === "FAST_FREIGHT"),
        production,
        storage: Math.floor(storage * 100),
        fill,
        flux: hub.maxFlux,
        capacity: hub.availableCapacity,
      };
    }),
  };
}
export type World = Awaited<ReturnType<typeof holdings>>["rows"][number];

export async function saveStocks(tx: Tx, rows: (Ore & { id: string })[], now: Date) {
  if (!rows.length) return;
  const data = rows.map(({ id, titanium, silicate, isotope }) => ({
    id,
    titanium,
    silicate,
    isotope,
  }));
  await tx.$executeRaw`UPDATE "SpaceObject" s SET titanium=r.titanium,silicate=r.silicate,isotope=r.isotope,"updatedAt"=${now}
    FROM jsonb_to_recordset(${JSON.stringify(data)}::jsonb) r(id text,titanium int,silicate int,isotope int) WHERE s.id=r.id`;
}
