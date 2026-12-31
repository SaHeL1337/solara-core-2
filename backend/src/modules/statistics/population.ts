import { prisma } from "../../lib/prisma";
import { botsEnabled } from "../bots/universe";
import { protectionMs } from "../users/protection";

type Counts = { registered: number; online: number; today: number };
type Group = Counts & { bot: boolean | null; peak: number };

// Only the visible game client supplies a heartbeat. Multiple tabs and devices
// share one timestamp. A delayed request must never move it backwards.
export async function markPresent(userId: string, now = new Date()) {
  // The first visible visit across the protection deadline is also the first
  // chance to read its notice. Advance the timestamp and deliver atomically,
  // so another tab or deleting the message can never replay the transition.
  await prisma.$executeRaw`
    WITH previous AS MATERIALIZED (
      SELECT "lastSeen" FROM "CommanderPresence" WHERE "userId"=${userId} FOR UPDATE
    ), seen AS (
      INSERT INTO "CommanderPresence" ("userId", "lastSeen")
      SELECT ${userId}, ${now} FROM (SELECT count(*) FROM previous) prior
      ON CONFLICT ("userId") DO UPDATE SET "lastSeen" = EXCLUDED."lastSeen",
        "previousVisit"=CASE WHEN EXCLUDED."lastSeen"-"CommanderPresence"."lastSeen">interval '15 minutes'
          THEN "CommanderPresence"."lastSeen" ELSE "CommanderPresence"."previousVisit" END
      WHERE "CommanderPresence"."lastSeen" < EXCLUDED."lastSeen"
      RETURNING "userId"
    )
    INSERT INTO "Message" (id,"recipientId","senderId",title,body,tags,"createdAt")
    SELECT gen_random_uuid()::text, u.id, '0', 'Attack protection expired',
      '{"type":"PROTECTION_ENDED","reason":"expired"}', ARRAY['system','protection'],
      u."riftJoinedAt" + ${protectionMs} * interval '1 millisecond'
    FROM seen JOIN "User" u ON u.id=seen."userId" CROSS JOIN previous p
    WHERE u.id <> 'SYSTEM' AND NOT u."isNpc" AND u."isSetupComplete" AND NOT u."isDefeated"
      AND u."riftJoinedAt" <= ${new Date(+now-protectionMs)}
      AND p."lastSeen" >= u."riftJoinedAt"
      AND p."lastSeen" < u."riftJoinedAt" + ${protectionMs} * interval '1 millisecond'
      AND NOT EXISTS (SELECT 1 FROM "Provocation" WHERE id=u.id AND at >= u."riftJoinedAt")`;
}

function counts(row?: Group): Counts {
  return { registered: row?.registered ?? 0, online: row?.online ?? 0, today: row?.today ?? 0 };
}

// Sample in the worker too, so a record set during a bot-only session survives.
// Read the same pause scopes as the bot console. Rest and error journal entries
// can be written by the scheduler even if the pilot never checked in.
export async function samplePopulation(now = new Date()) {
  const cutoff = new Date(+now - 90_000);
  const midnight = new Date(now);
  midnight.setUTCHours(0, 0, 0, 0);
  const rows = await prisma.$queryRaw<Group[]>`
    WITH commanders AS (
      SELECT u."isNpc" AS bot, u."isSetupComplete" AND NOT u."isDefeated" AS eligible,
        CASE WHEN u."isNpc" THEN
          ${botsEnabled()} AND b.due IS NOT NULL AND b.until > ${now}
          AND NOT EXISTS (
            SELECT 1 FROM "BotSetting" s
            WHERE s.scope IN ('global', b.routine, b.id) AND s.value->>'pause' = 'true'
          )
        ELSE p."lastSeen" > ${cutoff} END AS online,
        CASE WHEN u."isNpc" THEN EXISTS (
          SELECT 1 FROM "BotEntry" e WHERE e.pilot = b.id
            AND e.at >= ${midnight} AND e.at <= ${now} AND e.kind NOT IN ('Rest', 'Blocked')
        ) ELSE p."lastSeen" >= ${midnight} END AS visited
      FROM "User" u
      LEFT JOIN "CommanderPresence" p ON p."userId" = u.id AND p."lastSeen" >= u."riftJoinedAt"
      LEFT JOIN "BotPilot" b ON b.id = u.id AND u."isNpc"
      WHERE u.id <> 'SYSTEM'
    )
    SELECT bot, count(*)::int AS registered,
      count(*) FILTER (WHERE eligible AND online)::int AS online,
      count(*) FILTER (WHERE eligible AND (visited OR (bot AND online)))::int AS today,
      coalesce((SELECT peak FROM "UniverseRecord" WHERE id = 1), 0) AS peak
    FROM commanders GROUP BY ROLLUP(bot)`;
  const total = rows.find((row) => row.bot === null)!;
  let peak = total.peak;
  if (total.online > peak) {
    // Concurrent samples from the API and worker can only raise the record.
    const [record] = await prisma.$queryRaw<{ peak: number }[]>`
      INSERT INTO "UniverseRecord" (id, peak) VALUES (1, ${total.online})
      ON CONFLICT (id) DO UPDATE SET peak = greatest("UniverseRecord".peak, EXCLUDED.peak)
      RETURNING peak`;
    peak = record.peak;
  }
  return {
    ...counts(total),
    peak,
    breakdown: {
      humans: counts(rows.find((row) => row.bot === false)),
      bots: counts(rows.find((row) => row.bot === true)),
    },
  };
}

export async function populationForViewer(admin: boolean) {
  const { breakdown, ...summary } = await samplePopulation();
  return admin ? { ...summary, breakdown } : summary;
}
