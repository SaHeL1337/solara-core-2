import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { activities, routines, rank, type Options } from "./rules";
import { botsEnabled } from "./universe";
import { strategies } from "./profiles";
import type { Memory } from "./rules";
import { policyFor } from "./scheduler";
import { protectedOwners } from "../users/protection";
import type { Decision } from "./planner";

class Invalid extends Error {}
const valid = (n: unknown, min: number, max: number) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
export function validate(options: Options) {
  const bounds = { range: [12, 95], reserve: [10, 75], pace: [60, 140] };
  const ok =
    options &&
    typeof options === "object" &&
    !Array.isArray(options) &&
    Object.keys(options).every((k) =>
      ["pause", "disabled", "focus", "expires", "weights", ...Object.keys(bounds)].includes(k),
    ) &&
    Object.entries(bounds).every(
      ([key, [min, max]]) => !(key in options) || valid(options[key as keyof Options], min, max),
    ) &&
    (!("pause" in options) || typeof options.pause === "boolean") &&
    (!("disabled" in options) ||
      (Array.isArray(options.disabled) &&
        options.disabled.length <= activities.length &&
        options.disabled.every((a) => activities.includes(a)))) &&
    (!("weights" in options) ||
      (options.weights &&
        typeof options.weights === "object" &&
        !Array.isArray(options.weights) &&
        Object.entries(options.weights).every(
          ([a, n]) => activities.some((k) => k === a) && valid(n, 40, 160),
        ))) &&
    (!("expires" in options) || valid(options.expires, 1, Date.now() + 7 * 86400000)) &&
    (!("focus" in options) ||
      (options.expires && options.focus && activities.includes(options.focus)));
  if (!ok) throw new Invalid("Invalid settings. Focus requires an expiry within seven days.");
}

export async function change(
  actor: string,
  input: { scope: string; reason: string; version: number; value: Options; undo?: string },
) {
  const { scope, reason, version, undo } = input;
  if (
    typeof scope !== "string" ||
    typeof reason !== "string" ||
    reason.trim().length < 3 ||
    reason.length > 180 ||
    !Number.isSafeInteger(version)
  )
    throw new Invalid("Enter a reason (3–180 characters).");
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(739246)`;
    if (
      !["global", ...routines].includes(scope) &&
      !(await tx.botPilot.count({ where: { id: scope } }))
    )
      throw new Invalid("Unknown group.");
    const old = await tx.botSetting.findUnique({ where: { scope } });
    if ((old?.version ?? 0) !== version) throw new Invalid("Settings have changed. Refresh first.");
    const value = undo
      ? ((await tx.botChange.findFirst({ where: { scope, id: undo } }))?.previous as Options)
      : input.value;
    validate(value);
    await tx.botChange.create({
      data: { scope, actor, reason: reason.trim(), value, previous: old?.value ?? {} },
    });
    return tx.botSetting.upsert({
      where: { scope },
      create: { scope, value, version: 1 },
      update: { version: { increment: 1 }, value },
    });
  });
}
export async function contestStats() {
  return prisma.$queryRaw`
 SELECT u."isNpc" AS bot, count(*)::int AS trips, count(*) FILTER(WHERE f."miningContested")::int AS contested,
 count(*) FILTER(WHERE f.recovery)::int AS debris, count(*) FILTER(WHERE collected=0)::int AS empty,
 round(100*sum(collected)/nullif(sum(f."cargoLimit"),0))::int AS utilization,
 round(sum(collected)*3600/nullif(sum(ships.n*extract(epoch from f."returnArrivalTime"-f."startTime")),0))::int AS "yield",
 round(avg(sqrt(power(f."targetX"-home.x,2)+power(f."targetY"-home.y,2)))::numeric,1)::float AS distance,
 sum(f."deliveredOre")::float AS delivered, sum(collected-f."deliveredOre")::float AS overflow
 FROM "FleetMovement" f JOIN "User" u ON f."userId"=u.id
 LEFT JOIN "SpaceObject" home ON home.id=f."originId"
 CROSS JOIN LATERAL (SELECT sum(count) AS n FROM "FleetShip" WHERE "fleetMovementId"=f.id) ships
 CROSS JOIN LATERAL (SELECT coalesce(sum(amount),0) AS collected FROM "FleetResource" WHERE "fleetMovementId"=f.id) cargo
 WHERE f."missionType"='MINE' AND f."miningGrade" BETWEEN 0 AND 4 AND f."deliveredOre" IS NOT NULL
 AND f."returnArrivalTime">NOW() - INTERVAL '24 hours' GROUP BY u."isNpc" ORDER BY u."isNpc"`;
}
// Measure pressure on commanders using the owner at launch. A capture must
// not move earlier launches into the winner's column.
export async function conflictStats() {
  const active = await prisma.user.findMany({
    where: { id: { not: "SYSTEM" }, isSetupComplete: true, planets: { some: {} } },
    select: { id: true },
  });
  const shields = await protectedOwners(
    prisma,
    active.map((u) => u.id),
  );
  const launches = await prisma.$queryRaw`
    WITH targets AS (
      SELECT a."isNpc" AS bot, d."isNpc" AS rival, d.id,
        count(*) FILTER (WHERE f."missionType"='SCAN') AS scans,
        count(*) FILTER (WHERE f."missionType"='ATTACK') AS raids,
        count(*) FILTER (WHERE f."missionType"='CONQUER') AS conquests,
        count(*) FILTER (WHERE f."missionType"='HOLD') AS reinforcements
      FROM "FleetMovement" f
      JOIN "User" a ON a.id=f."userId"
      JOIN "User" d ON d.id=f."targetOwner"
      WHERE f."startTime">now()-interval '24 hours'
        AND f."missionType" IN ('SCAN','ATTACK','CONQUER','HOLD')
        AND a.id<>d.id AND a.id<>'SYSTEM' AND d.id<>'SYSTEM'
      GROUP BY a."isNpc",d."isNpc",d.id
    )
    SELECT bot, rival, count(*)::int AS targets, sum(scans)::int AS scans,
      sum(raids)::int AS raids, sum(conquests)::int AS conquests,
      sum(reinforcements)::int AS reinforcements,
      max(raids+conquests+reinforcements)::int AS peak
    FROM targets GROUP BY bot,rival ORDER BY bot DESC,rival`;
  return {
    active: active.length,
    protected: shields.size,
    nextExpiry: [...shields.values()].sort((a, b) => +a - +b)[0] ?? null,
    launches,
  };
}

// Shared opportunities, so one asteroid may be in range of multiple colonies.
async function scarcity() {
  const [snapshot] = await prisma.$queryRaw<{ worlds: number; dry: number; mean: number }[]>`
    WITH reach AS (
      SELECT p.id, count(a.id) fields FROM "Planet" p
      JOIN "SpaceObject" h ON p.id=h.id
      LEFT JOIN "SpaceObject" o ON o.type='ASTEROID' AND o."siteKind" IS NULL
        AND o.x BETWEEN h.x-15 AND h.x+15 AND o.y BETWEEN h.y-15 AND h.y+15
        AND power(o.x-h.x,2)+power(o.y-h.y,2)<=225
      LEFT JOIN "Asteroid" a ON a.id=o.id AND a."depletedAt" IS NULL AND a.rarity<5
      WHERE p."ownerId"<>'SYSTEM' GROUP BY p.id
    ) SELECT count(*)::int worlds, count(*) FILTER(WHERE fields=0)::int dry,
      coalesce(round(avg(fields),1),0)::float AS mean FROM reach`;
  return snapshot;
}
const router = Router();
router.use((_req, res, next) => {
  if (!botsEnabled()) return res.sendStatus(404);
  res.set("Cache-Control", "no-store");
  next();
});
router.get("/", async (req, res, next) => {
  try {
    const pilot = String(req.query.pilot || ""),
      subject = String(req.query.subject || "")
        .trim()
        .slice(0, 100);
    const [roster, settings, changes] = await Promise.all([
      prisma.botPilot.findMany({ orderBy: [{ routine: "asc" }, { id: "asc" }] }),
      prisma.botSetting.findMany(),
      prisma.botChange.findMany({ take: 25, orderBy: { at: "desc" } }),
    ]);
    const pilots = await Promise.all(
      roster.map(async (b) => {
        const [user, last, blocked] = await Promise.all([
          prisma.user.findUniqueOrThrow({
            where: { id: b.id },
            select: {
              displayName: true,
              playerClass: true,
              _count: { select: { planets: true } },
              planets: {
                take: 1,
                orderBy: { id: "asc" },
                select: { spaceObject: { select: { x: true, y: true } } },
              },
            },
          }),
          prisma.botEntry.findFirst({
            where: { pilot: b.id, kind: { in: [...activities] } },
            orderBy: { at: "desc" },
            select: { kind: true, at: true, message: true },
          }),
          prisma.botEntry.count({
            where: { pilot: b.id, kind: "Blocked", at: { gte: new Date(Date.now() - 86400000) } },
          }),
        ]);
        return {
          id: b.id,
          routine: b.routine,
          style: strategies[b.style] ?? b.style,
          skill: (b.memory as Memory).skill ?? "Average",
          due: b.due,
          until: b.until,
          minutes: b.minutes,
          visits: b.visits,
          last,
          blocked,
          name: user.displayName,
          role: user.playerClass,
          worlds: user._count.planets,
          home: user.planets[0]?.spaceObject,
          goal:
            (b.pending as Decision | null)?.picked?.reason ?? (b.memory as { goal?: string }).goal,
          ...policyFor(b, settings, Date.now()),
        };
      }),
    );
    const kind = String(req.query.kind || "");
    const entries = await prisma.botEntry.findMany({
      where: {
        ...(pilot ? { pilot } : {}),
        ...(kind ? { kind } : {}),
        ...(subject
          ? {
              OR: [
                { subject },
                { details: { path: ["choices"], array_contains: [{ subject }] } },
                { details: { path: ["evidence", "fields"], array_contains: [{ id: subject }] } },
              ],
            }
          : {}),
      },
      orderBy: { at: "desc" },
      take: 45,
    });
    const ids = entries.flatMap((e) => {
      const r = (e.details as { receipt?: string }).receipt;
      return r ? [r] : [];
    });
    const [missions, offers] = await Promise.all([
      prisma.fleetMovement.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          status: true,
          resources: true,
          deliveredOre: true,
          miningContested: true,
        },
      }),
      prisma.marketOffer.findMany({
        where: { id: { in: ids } },
        select: { id: true, phase: true },
      }),
    ]);
    const journal = entries.map((e) => {
      const { choices, receipt, ...details } = e.details as Decision & { receipt?: string };
      const mission = missions.find((m) => m.id === receipt);
      const outcome = mission
        ? mission.status +
          " · " +
          mission.resources.reduce((n, r) => n + r.amount, 0) +
          " cargo" +
          (mission.deliveredOre === null ? "" : " · " + mission.deliveredOre + " delivered") +
          (mission.miningContested ? " · contested" : "")
        : offers.find((o) => o.id === receipt)?.phase;
      return {
        ...e,
        details,
        receipt,
        outcome,
        considered: subject
          ? choices?.filter((c) => c.subject === subject).map((c) => c.reason)
          : undefined,
      };
    });
    res.json({
      pilots,
      journal,
      changes,
      settings,
      activities,
      routines,
      mining: await contestStats(),
      conflict: await conflictStats(),
      scarcity: await scarcity(),
    });
  } catch (e) {
    next(e);
  }
});
router.post("/", async (req, res, next) => {
  try {
    res.json(await change((req as any).auth.userId, req.body));
  } catch (e) {
    if (e instanceof Invalid) return res.status(400).json({ error: e.message });
    next(e);
  }
});
// Rescore the recorded alternatives only. No observation, command or live write.
router.post("/preview", async (req, res, next) => {
  try {
    const { scope, value, id } = req.body;
    validate(value);
    const e = await prisma.botEntry.findUniqueOrThrow({ where: { id } });
    const d = e.details as Decision;
    if (!d.choices) throw new Invalid("Select an entry with recorded choices.");
    const pilot = await prisma.botPilot.findUniqueOrThrow({ where: { id: e.pilot } });
    if (![pilot.routine, pilot.id, "global"].includes(scope))
      throw new Invalid("Choose a scope that includes this commander.");
    const rows = (await prisma.botSetting.findMany()).filter((r) => r.scope !== scope);
    const { policy } = policyFor(pilot, [...rows, { scope, value, version: 0 }], Date.now());
    res.json(
      rank(d.choices, policy, d.seed, d.spread)
        .slice(0, 4)
        .map(({ score, reason }) => ({ score, reason })),
    );
  } catch (e) {
    if (e instanceof Invalid) return res.status(400).json({ error: e.message });
    next(e);
  }
});
export default router;
