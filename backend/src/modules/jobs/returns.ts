import { prisma } from "../../lib/prisma";

// A coordinated launch can bring a whole empire home in one tick. Fleets
// carrying loot and mining rewards still use the per-mission delivery path.
export async function returnEmptyFleets(now: Date) {
  const flights = await prisma.fleetMovement.findMany({
    where: {
      status: "RETURNING",
      returnArrivalTime: { lte: now },
      missionType: { not: "MINE" }, expeditionSeconds:0,
      resources: { none: {} },
    },
    orderBy: { originId: "asc" },
    select: { id: true, originId: true },
  });
  for (let i = 0; i < flights.length; i += 200) {
    const group = flights.slice(i, i + 200);
    const ids = group.map((f) => f.id);
    const origins = group.flatMap((f) => (f.originId ? [f.originId] : []));
    await prisma.$transaction(async (tx) => {
      // Lock in planet order. A lost home destroys the ships, even if it
      // changes hands while the worker is processing the rest of the batch.
      await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=ANY(${origins}::text[]) ORDER BY id FOR UPDATE`;
      await tx.$executeRaw`
        WITH arrivals AS (
          UPDATE "FleetMovement" SET status='COMPLETED'
          WHERE id=ANY(${ids}::text[]) AND status='RETURNING' AND "returnArrivalTime"<=${now}
          RETURNING id,"originId","userId"
        )
        INSERT INTO "PlanetShip" (id,"planetId",type,count)
        SELECT gen_random_uuid()::text,p.id,s.type,sum(s.count)::int
        FROM arrivals a JOIN "Planet" p ON p.id=a."originId" AND p."ownerId"=a."userId"
        JOIN "FleetShip" s ON s."fleetMovementId"=a.id AND s.count>0
        GROUP BY p.id,s.type
        ON CONFLICT ("planetId",type) DO UPDATE SET count="PlanetShip".count+EXCLUDED.count`;
    });
  }
}
