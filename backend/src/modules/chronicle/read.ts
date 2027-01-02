import { riftLabel } from "../rifts/labels";
import { Prisma, type Chronicle } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { minute } from "../mining/rules";

const day = 1440 * minute;
export const categories = [
  "battles",
  "victories",
  "raids",
  "pirates",
  "sieges",
  "wormholes",
] as const;
type Category = (typeof categories)[number];
export const periods = ["today", "yesterday", "week", "all"] as const;
export type Period = (typeof periods)[number];
export const sections = ["all", "battles", "conquests", "pirates", "wormholes"] as const;
type Section = (typeof sections)[number];

// Positive scores only. Each pilot's first major record can stand even
// after later rebalancing because all material values were frozen at impact.
const scores: Record<Category, Prisma.Sql> = {
  battles: Prisma.sql`CASE WHEN kind IN ('battle','siege') AND defender<>'' THEN damage END`,
  victories: Prisma.sql`CASE WHEN kind IN ('battle','siege') AND defender<>'' THEN CASE
   WHEN outcome IN ('attack','captured') THEN "defenseLoss"
   WHEN outcome IN ('defense','withdrawn','relieved') THEN "attackLoss" END END`,
  raids: Prisma.sql`CASE WHEN kind IN ('battle','siege','colony') THEN loot END`,
  pirates: Prisma.sql`CASE WHEN kind='pirate' AND outcome='attack' THEN "defenseLoss" END`,
  sieges: Prisma.sql`CASE WHEN kind='siege' AND defender<>'' THEN damage END`,
  wormholes: Prisma.sql`CASE WHEN kind='rift' THEN tier*10001 + COALESCE((contributors->0->>'share')::float,0)*100 END`,
};

export function summary(c: Chronicle) {
  const {
    id,
    kind,
    name,
    x,
    y,
    names,
    started,
    ended,
    publish,
    outcome,
    eliminated,
    tier,
    waves,
    ships,
    attackLoss,
    defenseLoss,
    damage,
    loot,
    debris,
  } = c;
  const contributors = c.contributors as { name: string; key: string; share: number }[];
  return {
    id,
    kind,
    name: kind === "rift" ? riftLabel(name) : name,
    x,
    y,
    names,
    started,
    ended,
    publish,
    outcome,
    eliminated,
    tier,
    waves,
    ships,
    attackLoss,
    defenseLoss,
    damage,
    loot,
    debris,
    leader: contributors[0],
    crew: contributors.length,
  };
}

function near(viewer: string) {
  return Prisma.sql`EXISTS (SELECT 1 FROM "Planet" p JOIN "SpaceObject" o ON o.id=p.id
 WHERE p."ownerId"=${viewer} AND o.x BETWEEN c.x-30 AND c.x+30 AND o.y BETWEEN c.y-30 AND c.y+30
 AND power(o.x-c.x,2)+power(o.y-c.y,2)<=900)`;
}
const world = Prisma.sql`true`;
function windowFor(period: Period, now: Date) {
  const midnight = new Date(now);
  midnight.setUTCHours(0, 0, 0, 0);
  if (period === "yesterday")
    return Prisma.sql`ended>=${new Date(+midnight - day)} AND ended<${midnight}`;
  if (period === "today") return Prisma.sql`ended>=${midnight}`;
  if (period === "week") return Prisma.sql`ended>=${new Date(+now - 7 * day)}`;
  return world;
}
export async function hall(category: Category, period: Period, now = new Date()) {
  const score = scores[category];
  const rows = await prisma.$queryRaw<Chronicle[]>`
   SELECT * FROM "Chronicle" WHERE publish<=${now} AND ${windowFor(period, now)}
   AND (${score})>0 ORDER BY (${score}) DESC, ended,id LIMIT 10`;
  return rows.map(summary);
}
export async function medals(now: Date) {
  const boards = await Promise.all(categories.map((c) => hall(c, "all", now)));
  const result = new Map<string, { category: Category; rank: number }[]>();
  boards.forEach((board, i) =>
    board.forEach((r, j) => {
      const list = result.get(r.id) ?? [];
      list.push({ category: categories[i], rank: j + 1 });
      result.set(r.id, list);
    }),
  );
  return result;
}
const filters: Record<Section, Prisma.Sql> = {
  all: world,
  battles: Prisma.sql`kind='battle'`,
  conquests: Prisma.sql`kind IN ('colony','siege')`,
  pirates: Prisma.sql`kind='pirate'`,
  wormholes: Prisma.sql`kind='rift'`,
};

// A rolling week sets the bar, with floors to exclude empty planets and
// routine scouts. Limit repeat appearances and fill a separate pirate quota.
// Major outcomes bypass both quotas. All reports remain addressable by ID.
export async function feed(
  viewer: string,
  section: Section,
  local: boolean,
  page: number,
  now = new Date(),
) {
  const since = new Date(+now - 7 * day);
  const rows = await prisma.$queryRaw<Chronicle[]>`
 WITH recent AS MATERIALIZED (
   SELECT id,kind,attacker,defender,ended,damage,loot,milestone,outcome,eliminated,tier,name,
     "attackLoss","defenseLoss",ships,
     row_number() OVER(PARTITION BY kind,attacker ORDER BY tier DESC, damage DESC,ended,id) AS personal
   FROM "Chronicle" c WHERE publish BETWEEN ${since} AND ${now} AND ${local ? near(viewer) : world}
 ), limits AS (
   SELECT greatest(1500,percentile_cont(.8) WITHIN GROUP (ORDER BY damage) FILTER(WHERE kind='battle' AND damage>0)) d,
   greatest(1200,percentile_cont(.9) WITHIN GROUP (ORDER BY loot) FILTER(WHERE kind='battle' AND loot>0)) l,
   greatest(3000,percentile_cont(.97) WITHIN GROUP (ORDER BY damage) FILTER(WHERE kind='pirate')) p
   FROM recent
 ), scored AS (
   SELECT *,ended::date AS report_day,
     (kind='rift' OR (kind='siege' AND defender<>'' AND outcome IN ('captured','relieved','withdrawn','defense'))
       ) AS major,
     CASE WHEN kind='pirate' THEN greatest(damage/p,"attackLoss"/3000.0)
       ELSE greatest(damage/d,loot/l) END importance
   FROM recent CROSS JOIN limits
 ), unique_hits AS (
   SELECT *,row_number() OVER(PARTITION BY report_day,kind,attacker,defender,major ORDER BY importance DESC,ended,id) n
   FROM scored WHERE major OR kind='expedition' OR importance>=1 OR (kind='colony' AND milestone)
    OR (kind='pirate' AND (tier>=5 OR (personal=1 AND tier>=3 AND outcome='attack')))
    OR (kind='battle' AND defender<>'' AND ships>=10 AND damage>=d/2)
 ), shortlist AS (
   SELECT *,row_number() OVER(PARTITION BY report_day,kind,major ORDER BY importance DESC,ended,id) place
   FROM unique_hits WHERE major OR n<=CASE WHEN kind='pirate' THEN 1 ELSE 2 END
 ), selected AS (
   SELECT id FROM shortlist WHERE (major OR place<=CASE WHEN kind IN ('pirate','colony','expedition') THEN 5 ELSE 15 END)
   AND ${filters[section]} ORDER BY ended DESC,id LIMIT 21 OFFSET ${page * 20}
 ) SELECT c.* FROM selected JOIN "Chronicle" c USING(id) ORDER BY ended DESC,id`;
  return { rows: rows.slice(0, 20).map(summary), more: rows.length > 20 };
}

export async function recap(viewer: string, local: boolean, now = new Date()) {
  const presence = await prisma.commanderPresence.findUnique({ where: { userId: viewer } });
  const previous =
    presence &&
    (+now - +presence.lastSeen > 15 * minute ? presence.lastSeen : presence.previousVisit);
  const since = previous ?? new Date(+now - day);
  const [totals] = await prisma.$queryRaw<
    { ships: number; captures: number; eliminations: number; closures: number }[]
  >`
 SELECT coalesce(sum(ships),0)::float AS ships,count(*) FILTER (WHERE kind='siege' AND outcome='captured')::int AS captures,
 count(*) FILTER(WHERE eliminated)::int AS eliminations,count(*) FILTER(WHERE kind='rift')::int AS closures
 FROM "Chronicle" c WHERE publish>${since} AND publish<=${now} AND ${local ? near(viewer) : world}`;
  return { ...totals, since, away: !!previous };
}

export async function report(id: string, now = new Date()) {
  const row = await prisma.chronicle.findFirst({
    where: { id, publish: { lte: now } },
    include: {
      steps: { orderBy: { position: "asc" }, select: { origin: true, detail: true } },
    },
  });
  if (!row) return null;
  return {
    ...summary(row),
    contributors: row.contributors,
    origins: new Set(row.steps.map((s) => s.origin).filter(Boolean)).size,
    steps: row.steps.map((s) => s.detail),
    medals: (await medals(now)).get(id) ?? [],
  };
}
