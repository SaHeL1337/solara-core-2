import { cost, resourcesPerPoint, fluxValue } from "../../config/balance/points";
import { Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { buildings, ships, tech } from "../../config/balance";
import { getBuildingConfig } from "../buildings/buildings.config.service";

export const refreshMs = 5 * 60_000;
const dayMs = 86_400_000;
// Reuse the game's actual price curves. A level 5 structure includes levels 1–4.
// The lookup tables are built once per process, never per player or planet.
const buildingPrices = JSON.stringify(
  Object.entries(buildings).flatMap(([type, config]) => {
    let total = 0;
    return Array.from({ length: config.maxLevel }, (_, i) => {
      total += cost(getBuildingConfig(type, i, i + 1).cost);
      return { type, level: i + 1, price: total };
    });
  }),
);
const shipPrices = JSON.stringify(
  Object.entries(ships).map(([type, s]) => ({ type, price: cost(s.cost) })),
);
const researchPrices = JSON.stringify(
  Object.entries(tech).map(([type, t]) => ({ type, price: t.costFlux * fluxValue })),
);

// A scoring rules rollout can rebuild today's standings within the current bucket.
export async function refreshHighscores(now = new Date(), { force = false } = {}) {
  const day = new Date(Math.floor(now.getTime() / dayMs) * dayMs);
  const yesterday = new Date(day.getTime() - dayMs);
  const bucket = new Date(Math.floor(now.getTime() / refreshMs) * refreshMs);
  return prisma.$transaction(
    async (tx) => {
      // Don't overlap during a rolling deploy. Readers see either complete snapshot.
      const [lock] = await tx.$queryRaw<
        { ok: boolean }[]
      >`SELECT pg_try_advisory_xact_lock(73510428) AS ok`;
      if (!lock.ok) return false;
      const [last] = await tx.$queryRaw<
        { stamp: Date | null }[]
      >`SELECT max("updatedAt") AS stamp FROM "Highscore"`;
      if (last.stamp && (last.stamp > now || (!force && last.stamp >= bucket))) return false;
      await tx.$executeRaw`DELETE FROM "Highscore" WHERE day < ${yesterday} OR day = ${day}`;
      await tx.$executeRaw`
      INSERT INTO "Highscore" (day, "userId", "updatedAt", buildings, units, research, planets, mining, raids, launches, flux)
      WITH players AS (
        SELECT id FROM "User" WHERE id <> 'SYSTEM' AND "isSetupComplete" AND NOT "isDefeated"
      ), worlds AS (
        SELECT p.id, p."ownerId" AS uid FROM "Planet" p JOIN players u ON u.id=p."ownerId"
      ), structures AS (
        SELECT w.uid, sum(v.price) AS value FROM worlds w
        JOIN "PlanetBuilding" b ON b."planetId"=w.id
        JOIN jsonb_to_recordset(${buildingPrices}::jsonb) v(type text,level int,price bigint)
          ON v.type=b.type AND v.level=b.level GROUP BY w.uid
      ), ships AS (
        SELECT w.uid, s.type, s.count FROM worlds w JOIN "PlanetShip" s ON s."planetId"=w.id
        UNION ALL
        SELECT f."userId", s.type, s.count FROM "FleetMovement" f
        JOIN "FleetShip" s ON s."fleetMovementId"=f.id
        WHERE f.status IN ('EN_ROUTE','RETURNING','HOLDING','OPERATING')
      ), fleets AS (
        SELECT s.uid, sum(s.count * v.price) AS value FROM ships s
        JOIN jsonb_to_recordset(${shipPrices}::jsonb) v(type text,price bigint) ON v.type=s.type
        WHERE s.count>0 GROUP BY s.uid
      ), sciences AS (
        SELECT r."userId" uid, sum(v.price * r.level) AS value FROM "ResearchedNode" r
        JOIN jsonb_to_recordset(${researchPrices}::jsonb) v(type text,price bigint) ON v.type=r."nodeId"
        GROUP BY 1
      ), deliveries AS (
        SELECT f."userId" uid, f."missionType" mission, f."minedFlux", f."cargoLimit",
          (SELECT sum(r.amount) FROM "FleetResource" r WHERE r."fleetMovementId"=f.id AND r.amount>0) AS load
        FROM "FleetMovement" f WHERE f.status='COMPLETED' AND f."missionType" IN ('MINE','ATTACK')
          AND f."returnArrivalTime" BETWEEN ${day} AND ${now}
          AND EXISTS (SELECT 1 FROM "FleetShip" s WHERE s."fleetMovementId"=f.id AND s.count>0)
      ), hauls AS (
        SELECT uid, sum(load) FILTER (WHERE mission='MINE') mined, sum(load) FILTER (WHERE mission='ATTACK') loot,
          sum("minedFlux") FILTER (WHERE mission='MINE' AND "cargoLimit">0) discoveries
        FROM deliveries GROUP BY uid
      )
      SELECT ${day}, u.id, ${now},
        floor(coalesce(b.value,0)/${resourcesPerPoint}), floor(coalesce(f.value,0)/${resourcesPerPoint}),
        floor(coalesce(r.value,0)/${resourcesPerPoint}), coalesce(p.n,0),
        coalesce(h.mined,0), coalesce(h.loot,0), coalesce(l.n,0),
        coalesce(g.flux,0) + coalesce(x.earned,0) + coalesce(a.reward,0) + coalesce(h.discoveries,0)
      FROM players u
      LEFT JOIN (SELECT uid, count(*) n FROM worlds GROUP BY uid) p ON p.uid=u.id
      LEFT JOIN structures b ON b.uid=u.id
      LEFT JOIN fleets f ON f.uid=u.id
      LEFT JOIN sciences r ON r.uid=u.id
      LEFT JOIN hauls h ON h.uid=u.id
      LEFT JOIN (SELECT "userId", count(*) n FROM "FleetMovement" WHERE "startTime" BETWEEN ${day} AND ${now} GROUP BY 1) l ON l."userId"=u.id
      LEFT JOIN "FrontierReward" g ON g."userId"=u.id AND g.day=${day}
      LEFT JOIN (SELECT "userId", sum("fluxGained") earned FROM "FluxTrade" WHERE "createdAt" BETWEEN ${day} AND ${now} GROUP BY 1) x ON x."userId"=u.id
      LEFT JOIN (SELECT "userId", sum(reward) reward FROM "RiftContribution" WHERE "closedAt" BETWEEN ${day} AND ${now} GROUP BY 1) a ON a."userId"=u.id
    `;
      return true;
    },
    { timeout: 60_000 },
  );
}

export function startHighscores() {
  let busy = false;
  let completed = -1;
  async function tick() {
    const bucket = Math.floor(Date.now() / refreshMs);
    if (busy || completed === bucket) return;
    busy = true;
    try {
      await refreshHighscores();
      completed = bucket;
    } catch (e) {
      console.error("Highscore refresh failed", e);
    } finally {
      busy = false;
    }
  }
  void tick();
  setInterval(tick, 15_000);
}

const columns = {
  all: Prisma.sql`buildings + units + research`,
  buildings: Prisma.sql`buildings`,
  units: Prisma.sql`units`,
  research: Prisma.sql`research`,
  planets: Prisma.sql`planets`,
  mining: Prisma.sql`mining`,
  raids: Prisma.sql`raids`,
  launches: Prisma.sql`launches`,
  flux: Prisma.sql`flux`,
};
type Category = keyof typeof columns;
export function isCategory(value: unknown): value is Category {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(columns, value);
}
export const pageSize = 25;
type Standing = Record<Category, number> & {
  key: string;
  name: string;
  mine: boolean;
  rank: number | null;
  previousRank: number | null;
  gap: number | null;
};
type Board = {
  hasPrevious: boolean;
  updatedAt: Date | null;
  total: number;
  matches: number;
  page: number;
  me: Standing | null;
  rows: Standing[];
};

const dailyRank = (score: Prisma.Sql) =>
  Prisma.sql`CASE WHEN ${score} > 0 THEN rank() OVER (PARTITION BY day ORDER BY ${score} DESC) END`;

type Overall = { rank: number | null; score: number };

async function loadOverall() {
  const rows = await prisma.$queryRaw<(Overall & { userId: string })[]>`
    SELECT "userId", (${columns.all})::float8 AS score, (${dailyRank(columns.all)})::int AS rank
    FROM "Highscore" WHERE day = (SELECT max(day) FROM "Highscore")
  `;
  return new Map(rows.map(({ userId, rank, score }) => [userId, { rank, score }]));
}

// Snapshots store points, not places. Share one global ranking across map requests.
// Each publication inserts every row in one transaction (xmin), even on a forced
// refresh at the same timestamp. The count also catches individual player resets.
let overall: { version: string; standings: ReturnType<typeof loadOverall> } | undefined;
export async function overallStandings() {
  const [snapshot] = await prisma.$queryRaw<{ version: string }[]>`
    SELECT concat(max(xmin::text::bigint), '/', count(*)) AS version
    FROM "Highscore" WHERE day = (SELECT max(day) FROM "Highscore")
  `;
  if (overall?.version !== snapshot.version) {
    const standings = loadOverall();
    overall = { version: snapshot.version, standings };
    standings.catch(() => {
      if (overall?.standings === standings) overall = undefined;
    });
  }
  return overall.standings;
}

export async function getHighscores(
  userId: string,
  category: Category,
  search: string,
  page: number | "me",
) {
  const score = columns[category];
  // Rank before filtering or paginating. Ties share a place, and the next
  // distinct score gives the actual gap even across a tied group.
  const [board] = await prisma.$queryRaw<Board[]>`
    WITH latest AS (SELECT max(day) d FROM "Highscore"),
    scored AS (
      SELECT h.*, buildings + units + research AS total, ${score} AS value,
        ${dailyRank(score)} AS place
      FROM "Highscore" h CROSS JOIN latest WHERE day >= d - 1
    ), standings AS (
      SELECT s.*, u."isNpc" AS npc, coalesce(nullif(btrim(u."displayName"), ''), 'Commander') AS name,
        s."userId"=${userId} AS mine, y.place AS previous,
        min(s.value) OVER (ORDER BY s.value DESC GROUPS BETWEEN 1 PRECEDING AND 1 PRECEDING) - s.value + 1 AS gap
      FROM scored s JOIN latest ON s.day=latest.d
      JOIN "User" u ON u.id=s."userId"
      LEFT JOIN scored y ON y."userId"=s."userId" AND y.day=s.day-1
    ), entries AS (
      SELECT "updatedAt", mine, value, name, "userId",
        jsonb_build_object('key',left(encode(sha256(convert_to("userId",'UTF8')), 'hex'),32),
          'name',name,'npc',npc,'mine',mine,'rank',place,'previousRank',previous,'gap',gap,
          'all',total,'buildings',buildings,'units',units,'research',research,'planets',planets,
          'mining',mining,'raids',raids,'launches',launches,'flux',flux) AS entry
      FROM standings
    ), filtered AS (
      SELECT entry, mine, row_number() OVER (ORDER BY value DESC, lower(name), "userId") AS n
      FROM entries WHERE strpos(lower(name), lower(${search}))>0
    ), paging AS (
      SELECT count(*)::int AS matches, least(
        greatest((count(*)-1)/${pageSize},0),
        coalesce(${page === "me" ? null : page - 1}::int, (max(n) FILTER (WHERE mine)-1)/${pageSize}, 0)
      )::int AS offset_pages FROM filtered
    )
    SELECT (SELECT max("updatedAt") FROM entries) AS "updatedAt",
      EXISTS (SELECT 1 FROM "Highscore" h JOIN latest ON h.day=latest.d-1) AS "hasPrevious",
      (SELECT count(*)::int FROM entries) AS total, matches, offset_pages+1 AS page,
      (SELECT entry FROM entries WHERE mine) AS me,
      coalesce((SELECT jsonb_agg(entry ORDER BY n) FROM filtered
        WHERE n > offset_pages*${pageSize} AND n <= (offset_pages+1)*${pageSize}), '[]'::jsonb) AS rows
    FROM paging
  `;
  return { ...board, pageSize, category, refreshMs };
}

// One pass over both snapshots. Rank before filtering so ties and unranked
// categories follow the leaderboard even for a brand new commander.
export async function profileScores(id: string) {
  const values = Prisma.join(
    Object.entries(columns).map(([key, score]) => Prisma.sql`(${key}::text, ${score})`),
  );
  return prisma.$queryRaw<{
    category: Category;
    score: number;
    rank: number | null;
    previousRank: number | null;
    updatedAt: Date;
  }[]>`
    WITH latest AS (SELECT max(day) d FROM "Highscore"),
    ranked AS (
      SELECT day, "userId", "updatedAt", category, score,
        CASE WHEN score > 0 THEN rank() OVER (PARTITION BY day, category ORDER BY score DESC) END AS place
      FROM "Highscore" CROSS JOIN latest
      CROSS JOIN LATERAL (VALUES ${values}) v(category,score)
      WHERE day >= d - 1
    )
    SELECT t.category, t.score::float8 AS score, t.place::int AS rank, y.place::int AS "previousRank", t."updatedAt"
    FROM ranked t JOIN latest ON t.day=latest.d
    LEFT JOIN ranked y ON y.day=t.day-1 AND y."userId"=t."userId" AND y.category=t.category
    WHERE t."userId"=${id}
  `;
}
