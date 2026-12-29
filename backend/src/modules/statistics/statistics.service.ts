import { prisma } from "../../lib/prisma";
import type { MissionType } from "../../generated/prisma";

const dayMs = 86400000;
function cargo() {
  return { total: 0, trips: 0, largest: 0, titanium: 0, silicate: 0, isotope: 0 };
}
function daily(date: string) {
  return {
    date,
    mining: { ...cargo(), rare: 0, capacity: 0, loaded: 0, discoveries: 0 },
    raids: cargo(),
    launches: { total: 0, missions: {} as Partial<Record<MissionType, number>> },
    flux: { frontier: 0, mining: 0, total: 0, exchanges: 0, largest: 0, rifts: 0 },
  };
}

export class StatisticsService {
  async getDailyStatistics(userId: string, now = new Date()) {
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const start = new Date(midnight - 29 * dayMs);
    const days = Array.from({ length: 30 }, (_, i) =>
      daily(new Date(start.getTime() + i * dayMs).toISOString().slice(0, 10)),
    );
    const byDate = new Map(days.map((d) => [d.date, d]));

    // Prisma timestamps are stored in UTC. Aggregate in PostgreSQL so the response and
    // application memory stay bounded even for players sending thousands of fleets.
    const [cargoRows, launches, exchanges, bonuses, ore, frontier] = await Promise.all([
      prisma.$queryRaw<({ date: string; kind: "mining" | "raids" } & ReturnType<typeof cargo>)[]>`
        WITH trips AS (
          SELECT f.id, f."returnArrivalTime"::date AS day, f."missionType" AS mission,
            sum(r.amount) AS load,
            sum(CASE WHEN r.type='TITANIUM' THEN r.amount ELSE 0 END) AS titanium,
            sum(CASE WHEN r.type='SILICATE' THEN r.amount ELSE 0 END) AS silicate,
            sum(CASE WHEN r.type='ISOTOPE' THEN r.amount ELSE 0 END) AS isotope
          FROM "FleetMovement" f JOIN "FleetResource" r ON r."fleetMovementId"=f.id
          WHERE f."userId"=${userId} AND f.status='COMPLETED' AND f."missionType" IN ('MINE','ATTACK')
            AND f."returnArrivalTime" BETWEEN ${start} AND ${now} AND r.amount>0
            -- Conquest also marks destroyed fleets completed but removes their ships.
            AND EXISTS (SELECT 1 FROM "FleetShip" s WHERE s."fleetMovementId"=f.id AND s.count>0)
          GROUP BY f.id
        )
        SELECT to_char(day,'YYYY-MM-DD') AS date,
          CASE WHEN mission='MINE' THEN 'mining' ELSE 'raids' END AS kind,
          count(*)::int AS trips, sum(load)::float8 AS total, max(load)::float8 AS largest,
          sum(titanium)::float8 AS titanium, sum(silicate)::float8 AS silicate, sum(isotope)::float8 AS isotope
        FROM trips GROUP BY day, mission`,
      prisma.$queryRaw<{ date: string; mission: MissionType; count: number }[]>`
        SELECT to_char("startTime",'YYYY-MM-DD') AS date, "missionType" AS mission, count(*)::int AS count
        FROM "FleetMovement" WHERE "userId"=${userId} AND "startTime" BETWEEN ${start} AND ${now}
        GROUP BY 1,2`,
      prisma.$queryRaw<
        ({ date: string } & Omit<ReturnType<typeof daily>["flux"], "rifts" | "mining" | "frontier">)[]
      >`
        SELECT to_char("createdAt",'YYYY-MM-DD') AS date, sum("fluxGained")::float8 AS total,
          count(*)::int AS exchanges, max("fluxGained") AS largest
        FROM "FluxTrade" WHERE "userId"=${userId} AND "createdAt" BETWEEN ${start} AND ${now}
        GROUP BY 1`,
      prisma.$queryRaw<{ date: string; reward: number }[]>`
        SELECT to_char("closedAt",'YYYY-MM-DD') AS date, sum(reward)::float8 AS reward
        FROM "RiftContribution" WHERE "userId"=${userId} AND "closedAt" BETWEEN ${start} AND ${now}
        GROUP BY 1`,
      prisma.$queryRaw<
        { date: string; rare: number; capacity: number; loaded: number; discoveries: number }[]
      >`
        SELECT to_char(f."returnArrivalTime",'YYYY-MM-DD') AS date,
        count(*) FILTER(WHERE f."miningGrade">=2 AND EXISTS(SELECT 1 FROM "FleetResource" r WHERE r."fleetMovementId"=f.id AND r.amount>0))::int AS rare,
        sum(f."cargoLimit")::float8 AS capacity,
        coalesce(sum((SELECT sum(r.amount) FROM "FleetResource" r WHERE r."fleetMovementId"=f.id)),0)::float8 AS loaded,
        sum(f."minedFlux")::float8 AS discoveries
        FROM "FleetMovement" f WHERE f."userId"=${userId} AND f."missionType"='MINE' AND f.status='COMPLETED'
        AND f."cargoLimit">0 AND f."returnArrivalTime" BETWEEN ${start} AND ${now}
        AND EXISTS(SELECT 1 FROM "FleetShip" s WHERE s."fleetMovementId"=f.id AND s.count>0)
        GROUP BY 1`,
      prisma.frontierReward.findMany({where:{userId,day:{gte:new Date(start),lte:now}}}),
    ]);
    for (const { date, kind, ...cargo } of cargoRows) Object.assign(byDate.get(date)![kind], cargo);
    for (const { date, mission, count } of launches) {
      const summary = byDate.get(date)!.launches;
      summary.missions[mission] = count;
      summary.total += count;
    }
    for (const { date, ...flux } of exchanges) byDate.get(date)!.flux = { ...flux, frontier:0, rifts: 0, mining: 0 };
    for (const {day,flux} of frontier) {
      const row = byDate.get(day.toISOString().slice(0,10))!.flux;
      row.frontier = flux;
      row.total += flux;
    }
    for (const { date, reward } of bonuses) {
      const item = byDate.get(date)!.flux;
      item.total += reward;
      item.rifts = reward;
    }
    for (const { date, ...details } of ore) {
      const day = byDate.get(date)!;
      Object.assign(day.mining, details);
      day.flux.mining = details.discoveries;
      day.flux.total += details.discoveries;
    }
    return { days, resetAt: new Date(midnight + dayMs), serverTime: now };
  }

  // Retain the former seven-day mining response for older clients.
  async getMiningStatistics(userId: string) {
    const { days } = await this.getDailyStatistics(userId);
    const { total: totalToday, trips: asteroidsMined, titanium, silicate, isotope } = days[29].mining;
    const totalYesterday = days[28].mining.total;
    return {
      today: { asteroidsMined, titanium, silicate, isotope },
      totalToday,
      totalYesterday,
      percentChange: totalYesterday
        ? Math.round(((totalToday - totalYesterday) * 1000) / totalYesterday) / 10
        : totalToday
          ? 100
          : 0,
      chartData: days.slice(-7).map((d) => ({ date: d.date, totalMined: d.mining.total })),
    };
  }
}
export const statisticsService = new StatisticsService();
