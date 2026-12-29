import { prisma } from "../../lib/prisma";
import { mines } from "../../config/balance";
import { planetProduction, productionOwner } from "../resources/production";
import { eligibleOwner } from "../bots/universe";
import { total, minute } from "../mining/rules";
import { regionalScores } from "./regions";

// A bounded time series also gives the Balance Lab passive income estimates
// without writing a metric on every lazy resource sync.
export async function sampleRegions(now = new Date()) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(739243)`;
      const last = await tx.regionSample.findFirst({ orderBy: { at: "desc" } });
      if (last && +now - +last.at < 15 * minute) return;
      const systems = await tx.solarSystem.findMany({
        select: {
          id: true,
          development: true,
          sampledAt: true,
          star: { select: { x: true, y: true } },
        },
      });
      const colonies = await tx.planet.findMany({
        where: { ownerId: { not: "SYSTEM" }, owner: eligibleOwner() },
        select: {
          spaceObject: { select: { systemId: true } },
          owner: productionOwner,
          buildings: { where: { type: { in: [...mines] } }, select: { level: true, type: true } },
        },
      });
      let production = 0;
      const levels = [];
      for (const c of colonies) {
        production += total(planetProduction(c.buildings, c.owner).production);
        const systemId = c.spaceObject.systemId;
        if (systemId)
          levels.push({ systemId, mines: c.buildings.reduce((n, b) => n + b.level, 0) / 3 });
      }
      const scores = regionalScores(
        systems.map((s) => ({ ...s, ...s.star })),
        levels,
        now,
      );
      await tx.$executeRaw`UPDATE "SolarSystem" s SET development=r.score,"sampledAt"=${now}
      FROM jsonb_to_recordset(${JSON.stringify(scores)}::jsonb) AS r(id text,score float8) WHERE s.id=r.id`;
      await tx.regionSample.create({ data: { at: now, production } });
      await tx.regionSample.deleteMany({ where: { at: { lt: new Date(+now - 25 * 3600000) } } });
    },
    { timeout: 30000 },
  );
}
