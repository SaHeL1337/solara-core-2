import { prisma } from "../../lib/prisma";
import { assignStyles, random, styles, type Memory } from "./rules";

export const strategies: Record<string, string> = {
  Miner: "Industrialist",
  Raider: "Warlord",
  Pioneer: "Expansionist",
  Defender: "Fortress",
  Trader: "Economist",
  Builder: "Opportunist",
};
export const skills = ["Casual", "Average", "Experienced", "Competitive"] as const;
export type Skill = (typeof skills)[number];
type Pilot = { id: string; routine: string; playerClass: string | null };

// Proportional group sizes, rounded at cumulative boundaries. Prefer keeping
// existing schedules when the original class distribution permits it.
export function profiles(pilots: Pilot[]) {
  const sorted = [...pilots].sort(
    (a, b) => random(a.id + "/profile")() - random(b.id + "/profile")() || a.id.localeCompare(b.id),
  );
  const pool = new Set(sorted);
  const assignments = new Map<string, { routine: string; skill: Skill; style: string }>();
  const quota = (n: number) => Math.round((n * pilots.length) / 150);
  const classes = new Set(sorted.map((p) => p.playerClass));
  // Attendance size and cumulative skill boundaries within each band.
  for (const [routine, size, competitive, experienced, average] of [
    ["Dedicated", quota(25), 6, 18, 25],
    ["Regular", quota(80) - quota(25), 1, 7, 49],
    ["Casual", pilots.length - quota(80), 0, 0, 6],
  ] as const) {
    const group: Pilot[] = [];
    const byClass = new Map(
      [...classes].map((c) => [
        c,
        [...pool]
          .filter((p) => p.playerClass === c)
          .sort((a, b) => Number(b.routine === routine) - Number(a.routine === routine)),
      ]),
    );
    // Give dedicated play an even class mix. Split the remaining classes
    // proportionally so a legacy imbalance doesn't all land in Casual.
    const lists = [...byClass.values()]
      .filter((list) => list.length)
      .map((list) => ({
        list,
        share: routine === "Dedicated" ? 1 : list.length,
        assigned: 0,
      }));
    while (group.length < size) {
      const next = lists
        .filter((x) => x.list.length)
        .sort((a, b) => (a.assigned + 0.5) / a.share - (b.assigned + 0.5) / b.share)[0];
      next.assigned++;
      const p = next.list.shift()!;
      pool.delete(p);
      group.push({ ...p, routine });
    }
    const roles = assignStyles(group);
    // Pick across styles and classes so the strongest group is varied too.
    const seen = new Set<string>();
    const counts = new Map<string | null, number>();
    for (let i = 0; group.length; i++) {
      if (seen.size === styles.length) seen.clear();
      const penalty = (p: Pilot) =>
        (counts.get(p.playerClass) ?? 0) + 10 * Number(seen.has(roles.get(p.id)!));
      group.sort((a, b) => penalty(a) - penalty(b));
      const p = group.shift()!;
      const style = roles.get(p.id)!;
      seen.add(style);
      counts.set(p.playerClass, (counts.get(p.playerClass) ?? 0) + 1);
      const skill =
        i < quota(competitive)
          ? "Competitive"
          : i < quota(experienced)
            ? "Experienced"
            : i < quota(average)
              ? "Average"
              : "Casual";
      assignments.set(p.id, { routine, style, skill });
    }
  }
  return assignments;
}

// Upgrade only legacy pilots once. Do not reset visits, timers, cooldowns,
// policies or pending commands. Never touch player state or revive a pilot.
export async function upgradeProfiles() {
  const legacy = await prisma.$queryRaw<
    unknown[]
  >`SELECT 1 FROM "BotPilot" WHERE memory->>'skill' IS NULL LIMIT 1`;
  if (!legacy.length) return;
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(739245)`;
      const pilots = await tx.$queryRaw<
        (Pilot & { memory: Memory })[]
      >`SELECT b.id,b.routine,b.memory,u."playerClass" FROM "BotPilot" b JOIN "User" u ON u.id=b.id WHERE u."isNpc" ORDER BY b.id FOR UPDATE OF b`;
      const assigned = profiles(pilots);
      for (const p of pilots) {
        if (p.memory.skill) continue;
        const { skill, ...data } = assigned.get(p.id)!;
        await tx.botPilot.update({
          where: { id: p.id },
          data: { ...data, memory: { ...p.memory, skill } },
        });
      }
    },
    { timeout: 15000 },
  );
}
