import { prisma } from "../../lib/prisma";
import { regions, stageOf } from "../frontier/regions";

type Row = {
  stage: number;
  kind: string;
  attempts: number;
  wins: number;
  cargo: number;
  flux: number;
};
export async function regionReport(now = new Date()) {
  const samples = await prisma.regionSample.findMany({
    orderBy: { at: "asc" },
    where: { at: { lte: now } },
  });
  const since = new Date(Math.max(+now - 86400000, +(samples[0]?.at ?? now)));
  // Sample the gross production rate, including output that storage would discard.
  let passive = 0;
  for (const [i, s] of samples.entries()) {
    const end = +(samples[i + 1]?.at ?? now);
    passive += (s.production * Math.max(0, end - Math.max(+s.at, +since))) / 3600000;
  }
  const [systems, objects, traffic] = await Promise.all([
    prisma.solarSystem.findMany({
      select: { development: true, star: { select: { x: true, y: true, name: true } } },
      orderBy: { development: "desc" },
    }),
    prisma.$queryRaw<{ stage: number; kind: string; count: number; stock: number }[]>`
      SELECT o."regionStage" stage,coalesce(o."siteKind",'FIELD') kind, count(*)::int AS count,
        sum(greatest(0,o.titanium+o.silicate+o.isotope-coalesce(a.reserve,0)))::float8 stock
      FROM "SpaceObject" o LEFT JOIN "Asteroid" a ON a.id=o.id
      WHERE (o.type='ASTEROID' OR (o.type='SITE' AND o."siteKind"<>'SPENT'))
        AND (o."siteEnds" IS NULL OR o."siteEnds">${now}) AND a."depletedAt" IS NULL
        AND (a."expiresAt" IS NULL OR a."expiresAt">${now})
        AND (o."publicAt" IS NULL OR o."publicAt"<=${now})
      GROUP BY 1,2`,
    prisma.$queryRaw<Row[]>`
      WITH trips AS (
        SELECT f."encounterStage" stage, f.encounter kind, f."encounterFlux", f."minedFlux",
          CASE WHEN f.encounter IN ('SIGNAL','EXPEDITION') THEN coalesce(f."deliveredOre",0)
          ELSE coalesce((SELECT sum(r.amount) FROM "FleetResource" r WHERE r."fleetMovementId"=f.id),0) END haul
        FROM "FleetMovement" f
        WHERE f.status='COMPLETED' AND f.encounter IS NOT NULL
          AND (f."returnArrivalTime" BETWEEN ${since} AND ${now}
            OR (f."returnArrivalTime" IS NULL AND f."arrivalTime" BETWEEN ${since} AND ${now}))
          AND (f."returnArrivalTime" IS NULL OR EXISTS (SELECT 1 FROM "FleetShip" s WHERE s."fleetMovementId"=f.id AND s.count>0))
      )
      SELECT stage,kind,count(*)::int attempts,
        count(*) FILTER(WHERE "encounterFlux" IS NOT NULL OR haul>0)::int wins,
        sum(haul)::float8 cargo,sum(coalesce("encounterFlux",0)+"minedFlux")::float8 flux
      FROM trips GROUP BY 1,2 ORDER BY 1,2`,
  ]);
  const stages = regions.map((r, i) => {
    const stars = systems.filter((s) => stageOf(s.development) === i);
    const supply = objects.filter((o) => o.stage === i);
    const count = (kind: string) => supply.find((o) => o.kind === kind)?.count ?? 0;
    return {
      name: r.name,
      level: r.level,
      systems: stars.length,
      example: stars.length ? { ...stars[0].star, score: stars[0].development } : undefined,
      pirates: count("PIRATE"),
      signals: count("SIGNAL"),
      fields: count("FIELD"),
      ore: supply.find((o) => o.kind === "FIELD")?.stock ?? 0,
      loot: supply.find((o) => o.kind === "PIRATE")?.stock ?? 0,
    };
  });
  return { since, now, passive: Math.round(passive), stages, traffic };
}
