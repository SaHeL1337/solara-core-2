import { Prisma, type Chronicle } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { medals, summary } from "./read";

// All historical lookups use public commander keys. The target's current
// owner, name and garrison are irrelevant to a past engagement.
function involved(key: string) {
  return Prisma.sql`(attacker=${key} OR defender=${key} OR
  (kind='rift' AND contributors @> ${JSON.stringify([{ key }])}::jsonb))`;
}
export async function appearances(key: string, page: number, now = new Date()) {
  const rows = await prisma.$queryRaw<Chronicle[]>`
   SELECT * FROM "Chronicle" WHERE publish<=${now} AND ${involved(key)}
   ORDER BY ended DESC,id LIMIT 7 OFFSET ${page * 6}`;
  return { rows: rows.slice(0, 6).map(summary), more: rows.length > 6 };
}

type Career = {
  captures: number;
  eliminations: number;
  closures: number;
  pirates: number;
  defenses: number;
  victory: string | null;
  raid: string | null;
  destruction: string | null;
  defense: string | null;
  pirate: string | null;
  capture: string | null;
  elimination: string | null;
  rift: string | null;
};
export async function career(key: string, now = new Date()) {
  const [stats] = await prisma.$queryRaw<Career[]>`
 WITH mine AS MATERIALIZED (
  SELECT id,kind,outcome,ended,loot,damage,tier,eliminated,"attackLoss",
   attacker=${key} AS offense, defender=${key} AS defending,
   attacker=${key} AND outcome IN ('attack','captured') AS won,
   defender=${key} AND outcome IN ('defense','withdrawn','relieved') AS held,
   kind IN ('battle','siege') AND defender<>'' AS contested,
   CASE WHEN attacker=${key} THEN "defenseLoss" ELSE "attackLoss" END AS destroyed
  FROM "Chronicle" WHERE publish<=${now} AND ${involved(key)}
 )
 SELECT count(*) FILTER(WHERE offense AND outcome='captured' AND kind='siege')::int AS captures,
  count(*) FILTER(WHERE offense AND eliminated)::int AS eliminations,
  count(*) FILTER(WHERE kind='rift')::int AS closures,
  count(*) FILTER(WHERE kind='pirate' AND won)::int AS pirates,
  count(*) FILTER(WHERE held)::int AS defenses,
  (SELECT id FROM mine WHERE contested AND (won OR held) AND destroyed>0 ORDER BY damage DESC,ended,id LIMIT 1) AS victory,
  (SELECT id FROM mine WHERE offense AND kind IN ('battle','siege','colony') AND loot>"attackLoss" ORDER BY loot-"attackLoss" DESC,ended,id LIMIT 1) AS raid,
  (SELECT id FROM mine WHERE contested AND destroyed>0 ORDER BY destroyed DESC,ended,id LIMIT 1) AS destruction,
  (SELECT id FROM mine WHERE held AND destroyed>0 ORDER BY destroyed DESC,ended,id LIMIT 1) AS defense,
  (SELECT id FROM mine WHERE kind='pirate' AND won ORDER BY tier DESC,destroyed DESC,ended,id LIMIT 1) AS pirate,
  (SELECT id FROM mine WHERE kind='siege' AND outcome='captured' AND offense ORDER BY ended DESC,id LIMIT 1) AS capture,
  (SELECT id FROM mine WHERE eliminated AND offense ORDER BY ended DESC,id LIMIT 1) AS elimination,
  (SELECT id FROM mine WHERE kind='rift' ORDER BY tier DESC,ended,id LIMIT 1) AS rift
 FROM mine`;
  const { captures, eliminations, closures, pirates, defenses, ...ids } = stats;
  const board = await medals(now);
  const reports = await prisma.chronicle.findMany({
    where: {
      id: { in: [...board.keys(), ...Object.values(ids).filter((v): v is string => !!v)] },
      publish: { lte: now },
    },
  });
  const best = Object.fromEntries(
    Object.entries(ids).flatMap(([label, id]) => {
      const row = reports.find((r) => r.id === id);
      return row ? [[label, summary(row)]] : [];
    }),
  );
  const honors = reports
    .flatMap((r) => {
      const attacker = r.attacker === key,
        defender = r.defender === key;
      const contributor =
        r.kind === "rift" && (r.contributors as { key: string }[]).some((p) => p.key === key);
      if (!attacker && !defender && !contributor) return [];
      const ranks = board.get(r.id)?.filter((m) => {
        if (m.category === "raids") return attacker;
        if (m.category === "victories")
          return ["attack", "captured"].includes(r.outcome) ? attacker : defender;
        return true;
      });
      return ranks?.length ? [{ id: r.id, name: summary(r).name, ranks }] : [];
    })
    .sort(
      (a, b) => Math.min(...a.ranks.map((m) => m.rank)) - Math.min(...b.ranks.map((m) => m.rank)),
    );
  return { captures, eliminations, closures, pirates, defenses, best, honors };
}
