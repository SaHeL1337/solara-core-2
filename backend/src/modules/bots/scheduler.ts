import { availableName, profileKey } from "../users/names";
import { randomUUID } from "node:crypto";
import { Prisma, type BotPilot, type BotSetting } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import type { CommandTx } from "../../lib/command";
import { register, setupFields } from "../users/users.service";
import { botsEnabled } from "./universe";
import {
  actionKey,
  nextVisit,
  random,
  roster,
  settings,
  timetable,
  type Memory,
  type Intent,
  type Options,
} from "./rules";
import { profiles } from "./profiles";
import { observe } from "./observe";
import { plan, controllerVersion, type Decision } from "./planner";
import { execute } from "./execute";

const minute = 60000;
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
export function policyFor(
  bot: Pick<BotPilot, "id" | "routine">,
  values: BotSetting[],
  now: number,
) {
  const rows = ["global", bot.routine, bot.id].map((scope) =>
    values.find((v) => v.scope === scope),
  );
  const policy = settings(
    rows.map((row) => (row?.value ?? {}) as Options),
    now,
  );
  return {
    policy,
    version: rows.map((r) => r?.version ?? 0).join(".") + ":" + JSON.stringify(policy),
  };
}

// Once-only admission. A defeated pilot remains on the roster permanently.
// A fresh world waits for the first human to finish setup before the clock starts.
export function startingRoster(size = Number(process.env.SOLARA_ROSTER ?? roster.length)) {
  if (!Number.isInteger(size) || size < roster.length || size > 150)
    throw Error("Invalid starting roster size");
  const names = [
    "Rhea",
    "Lenn",
    "Tavi",
    "Astrid",
    "Una",
    "Orin",
    "Timo",
    "Rin",
    "Miro",
    "Ayla",
    "Kian",
    "Nash",
    "Iris",
  ];
  const families = [
    "Lane",
    "Vega",
    "Arden",
    "Reed",
    "Ash",
    "Sol",
    "Mira",
    "Kerr",
    "Holt",
    "Novak",
    "Rose",
    "Kato",
    "Cove",
  ];
  return Array.from({ length: size }, (_, i) => {
    const row = roster[i % roster.length];
    if (i < roster.length) return row;
    const j = i - roster.length;
    return [
      names[j % names.length] + families[Math.floor(j / names.length)],
      row[1],
      row[2],
    ] as const;
  });
}
export async function admit() {
  if (
    !botsEnabled() ||
    (await prisma.botPilot.count()) ||
    !(await prisma.user.count({
      where: { isNpc: false, isSetupComplete: true, id: { not: "SYSTEM" } },
    }))
  )
    return false;
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(739245)`;
      if (await tx.botPilot.count()) return false;
      if (await tx.user.count({ where: { isNpc: true } }))
        throw Error("Legacy NPCs present. Registration stopped.");
      const pilots = startingRoster().map(([name, routine, playerClass]) => {
        const now = Date.now();
        let id: string;
        do {
          id = randomUUID();
        } while (timetable(id, routine, now).end - now < 20 * minute);
        return { id, name, routine, playerClass };
      });
      const assigned = profiles(pilots);
      for (const { id, name, playerClass } of pilots) {
        const { style, routine, skill } = assigned.get(id)!;
        const now = Date.now();
        await register(tx, id);
        const base = name.replace(/ /g, "");
        let displayName = base;
        for (let suffix = 2; !(await availableName(tx, id, displayName, true)); suffix++)
          displayName = base + suffix;
        await tx.user.update({
          where: { id },
          data: { isNpc: true, ...setupFields(displayName, playerClass), riftJoinedAt: new Date() },
        });
        await tx.botPilot.create({
          data: {
            id,
            style,
            memory: { skill },
            routine,
            due: new Date(now + Math.round(random(id + "/first")() * 270000 + 4000)),
          },
        });
      }
      return true;
    },
    { timeout: 45000 },
  );
}

async function record(
  tx: CommandTx,
  b: BotPilot,
  kind: string,
  message: string,
  details: unknown,
  subject?: string,
) {
  await tx.botEntry.create({
    data: { id: b.id + "/" + b.turn, pilot: b.id, kind, message, subject, details: json(details) },
  });
  // Keep a rolling window per commander, including for the most active routine.
  if (b.turn % 30 === 0)
    await tx.$executeRaw`DELETE FROM "BotEntry" WHERE id IN (SELECT id FROM "BotEntry" WHERE pilot=${b.id} ORDER BY at DESC OFFSET 200)`;
}
const save = (tx: CommandTx, b: BotPilot, data: Prisma.BotPilotUpdateInput) =>
  tx.botPilot.update({
    where: { id: b.id },
    data: { pending: Prisma.DbNull, turn: { increment: 1 }, failures: 0, ...data },
  });

function remember(b: BotPilot, key: string, now: number, action?: Intent) {
  const m = b.memory as Memory;
  // Keep the per-opponent limit across planets, logins and unrelated orders.
  const contacts = (m.contacts ?? []).filter((c) => now - c.at < 6 * 3600000);
  if (
    action?.kind === "fleet" &&
    action.owner &&
    action.owner !== "SYSTEM" &&
    ["ATTACK", "CONQUER", "SCAN"].includes(action.mission)
  )
    contacts.unshift({ key: profileKey(action.owner), at: now, scan: action.mission === "SCAN" });
  return json({
    ...m,
    contacts: contacts.slice(0, 64),
    recent: [{ key, at: now }, ...(m.recent ?? []).filter((r) => now - r.at < 86400000)].slice(
      0,
      60,
    ),
  });
}
async function advance(tx: CommandTx, b: BotPilot) {
  const now = Date.now(),
    { id, routine } = b;
  const seed = id + "/" + b.turn,
    rand = random(seed + "/timing");
  const wake = timetable(id, routine, now);
  const { day, cap, tier, end } = wake;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(739246)`;
  const { policy, version } = policyFor(b, await tx.botSetting.findMany(), now);
  const minutes = day === b.day ? b.minutes : 0,
    visits = day === b.day ? b.visits : 0;
  const late = now - Number(b.due) > 5 * minute;
  const after = (ms: number) =>
    new Date(Math.min(+b.until!, now + Math.round((ms * 100) / policy.pace)));
  const sleep = async (reason: string) => {
    const next = nextVisit(id, routine, minutes >= cap ? end : now);
    await record(tx, b, "Rest", reason, { next, minutes, visits });
    await save(tx, b, { due: new Date(next), until: null });
  };
  if (policy.pause || late || end <= now || (b.until && (+b.until <= now || day !== b.day)))
    return sleep(
      policy.pause
        ? "Paused by administrator"
        : late
          ? "Missed visit · no catch-up"
          : "Visit ended",
    );
  if (!b.until) {
    const length = Math.min(
      Math.floor((end - now) / minute),
      cap - minutes,
      [2, 3, 2][tier] + Math.floor(rand() * [7, 10, 14][tier]),
    );
    if (length < 2 || visits >= [3, 7, 15][tier]) return sleep("Attention budget reached");
    await record(tx, b, "Visit", "Checked in for " + length + " minutes", {
      policy,
      version,
      minutes,
      visits,
    });
    await save(tx, b, {
      day,
      visits: visits + 1,
      minutes: minutes + length,
      until: new Date(now + length * minute),
      due: new Date(now + 1000),
    });
    return;
  }
  const pending = b.pending as Decision | null;
  if (pending?.picked) {
    const { activity, action, subject, reason } = pending.picked;
    if (
      pending.controllerVersion !== controllerVersion ||
      version !== pending.version ||
      now - pending.at > 90000
    ) {
      await record(tx, b, "Expired", "Discarded stale intent · observe again", pending, subject);
      await save(tx, b, { due: after(12000) });
      return;
    }
    const user = await tx.user.findUnique({
      where: { id },
      select: { isNpc: true, isDefeated: true, isSetupComplete: true },
    });
    if (!user?.isNpc || !user.isSetupComplete || user.isDefeated) {
      await save(tx, b, { due: null, until: null });
      return;
    }
    const receipt = await execute(tx, id, pending.planetId, action);
    await record(tx, b, activity, reason, { ...pending, receipt }, subject);
    await save(tx, b, {
      due: after(2200 + rand() * 5200),
      memory: remember(b, action.kind === "accept" ? "purchase" : actionKey(action), now, action),
    });
    return;
  }
  const view = await observe(b, policy, now);
  if (!view) {
    await save(tx, b, { due: null, until: null });
    return;
  }
  // Forecast a launch at the same time that the scheduler will execute it.
  const fleetDelay = 14000 + rand() * 21000;
  const decision = plan({ ...view, until: +b.until, launchAt: +after(fleetDelay) }, seed, version);
  const { picked } = decision;
  const cursor = (b.memory as Memory).cursor ?? 0;
  const previous = b.memory as Memory;
  const index = ((previous.index ?? 0) + 1) % view.rows.length;
  // Retain a short, bounded per-planet baseline. Paid pending hulls count
  // toward replacements and ships in flight still belong to their origin.
  const fleets = Object.fromEntries(
    Object.entries(previous.fleets ?? {})
      .filter(([, q]) => now - q.at < 6 * 60 * minute)
      .slice(-31),
  );
  if (!fleets[view.p.id] || now - fleets[view.p.id].at >= 2 * 60 * minute)
    fleets[view.p.id] = { at: now, value: decision.evidence.strategy.inventory };
  const memory = json({
    ...previous,
    fleets,
    goal: decision.goal,
    index,
    cursor: index ? cursor : view.license.owned > cursor + 24 ? cursor + 24 : 0,
  });
  if (!picked) {
    await record(tx, b, "Wait", decision.notes[0] ?? "Waiting for a useful order", decision);
    await save(tx, b, { due: after(16000 + rand() * 21000), memory });
    return;
  }
  const delay = picked.action.kind === "fleet" ? fleetDelay : 4400 + rand() * 9800;
  await save(tx, b, { due: after(delay), pending: json(decision), memory });
}

// Lock the pilot, not the world. The command, journal receipt and next due
// time all commit together. A failed command rolls back before the cooldown.
export async function tick() {
  if (!botsEnabled()) return false;
  let claimed: BotPilot | undefined;
  try {
    return await prisma.$transaction(
      async (tx) => {
        const [bot] = await tx.$queryRaw<
          BotPilot[]
        >`SELECT * FROM "BotPilot" WHERE due <= NOW() AT TIME ZONE 'UTC' ORDER BY due FOR UPDATE SKIP LOCKED LIMIT 1`;
        if (!bot) return false;
        claimed = bot;
        await advance(tx, bot);
        return true;
      },
      { timeout: 15000 },
    );
  } catch (error) {
    if (!claimed) throw error;
    const { id, turn } = claimed;
    await prisma.$transaction(async (tx) => {
      const [b] = await tx.$queryRaw<
        BotPilot[]
      >`SELECT * FROM "BotPilot" WHERE id=${id} AND turn=${turn} AND due IS NOT NULL FOR UPDATE`;
      if (!b) return;
      const pending = b.pending as Decision | null;
      const reason =
        error instanceof Error && error.constructor === Error
          ? error.message.slice(0, 160)
          : "Observation or command unavailable";
      if (!pending || reason.startsWith("Observation"))
        console.warn("Commander deferred", id, error instanceof Error ? error.name : "error");
      const now = Date.now();
      await record(tx, b, "Blocked", reason, pending ?? {}, pending?.picked?.subject);
      const memory = pending?.picked
        ? remember(b, "backoff/" + actionKey(pending.picked.action), now)
        : json(b.memory);
      await save(tx, b, {
        due: new Date(now + Math.min(240000, 21000 * 2 ** b.failures)),
        memory,
        failures: b.failures + 1,
      });
    });
    return true;
  }
}
