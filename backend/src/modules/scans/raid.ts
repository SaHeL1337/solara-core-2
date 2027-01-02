import { isNight } from "../combat/night";
import { ships } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import { raidLoot, resolveBattle, suggestedMargin, type Unit } from "../combat/engine";
import { total, type Ore } from "../mining/rules";
import { protectionUntil } from "../users/protection";
import { profileKey } from "../users/names";

type Observations = {
  resources?: Ore;
  buildings?: { type: string; level: number }[];
  shipsOnPlanet?: Unit[];
  shipsAway?: { ships: Unit[]; returnAt?: string | null }[];
  times?: Record<string, string>;
  failed?: boolean;
  probeAt?: string | null;
};

// Use only observations the commander can read. An absent section and an
// observed empty list are different, especially after a partial scan.
export function fighterRaid(
  r: Observations,
  neutral: boolean,
  available: number,
  seconds: number,
  observed: Date,
  now = new Date(),
) {
  const sectionTime = (key: string) => Date.parse(r.times?.[key] ?? observed.toISOString());
  const warnings: string[] = [];
  if (!r.shipsOnPlanet) warnings.push("Garrison not visible. Combat losses are unknown.");
  else if (sectionTime("shipsOnPlanet") < +observed)
    warnings.push(r.probeAt !== undefined
      ? "Garrison count predates the battle. Scan again to check survivors."
      : "Garrison not visible on the latest scan. Using the earlier count.");
  if (!r.shipsAway) warnings.push("Fleets away not visible. Ships could return before arrival.");
  else if (sectionTime("shipsAway") < +observed && !r.shipsAway.length)
    warnings.push("Fleets away were last checked earlier. Ships could return before arrival.");
  const defenders = [...(r.shipsOnPlanet ?? [])];
  if (r.shipsAway?.length) {
    const away = r.shipsAway;
    const label = away.length === 1 ? "1 fleet away" : away.length + " fleets away";
    // A newer garrison may already include ships from an older away list.
    if (sectionTime("shipsAway") !== sectionTime("shipsOnPlanet")) {
      warnings.push(
        label + " on an earlier scan. Excluded to avoid counting the same ships twice.",
      );
    } else {
      const expected = away.filter(
        (f) => f.returnAt && Date.parse(f.returnAt) <= +now + seconds * 1000,
      );
      const uncertain = away.filter((f) => !f.returnAt);
      for (const fleet of [...expected, ...uncertain]) defenders.push(...fleet.ships);
      const included = [...expected, ...uncertain].reduce(
        (n, fleet) => n + fleet.ships.reduce((sum, group) => sum + group.count, 0),
        0,
      );
      const detail = included
        ? `Counted ${included} ${included === 1 ? "ship" : "ships"} that could be home by arrival${uncertain.length ? " (including unknown return times)" : ""}.`
        : "Due back after arrival, so excluded from the estimate.";
      warnings.push(label + " at scan time. " + detail);
    }
  }
  if (
    (r.probeAt === undefined && r.failed && r.resources) ||
    (r.resources && sectionTime("resources") < +observed) ||
    (r.buildings && sectionTime("buildings") < +observed)
  )
    warnings.push("Some observations are from earlier reports. Scan again for a current picture.");
  else if (+now - +observed >= 3600000)
    warnings.push("This report is over an hour old. Defenses and stock may have changed.");
  if (!r.resources)
    return { warnings, blocked: "No stock report. Scan again or plan an attack manually." };

  const level = (type: string) => r.buildings?.find((b) => b.type === type)?.level ?? 0;
  const defense = neutral ? 0 : level("PLANETARY_DEFENSE");
  const loot = total(raidLoot(r.resources, Number.MAX_SAFE_INTEGER, level("SHIELD_GENERATOR")));
  const nightDefense = !neutral && isNight(+now + seconds * 1000);
  const fight = (count: number) =>
    resolveBattle([{ type: "FIGHTER", count }], defenders, defense, undefined, nightDefense);
  const enough = (count: number) => {
    const battle = fight(count);
    return battle.attackerWon && battle.ratio >= suggestedMargin && battle.cargo >= loot;
  };
  // Find the actual target separately from the available fleet. Only survivors
  // carry loot. A single hull type makes surviving capacity monotonic.
  let low = Math.max(1, Math.ceil(loot / ships.FIGHTER.capacity)),
    high = low;
  while (!enough(high)) {
    if (!Number.isSafeInteger(high) || high >= 2147483647)
      return { warnings, blocked: "Unable to estimate a Fighter raid. Plan manually." };
    high *= 2;
  }
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (enough(mid)) high = mid;
    else low = mid + 1;
  }
  const count = Math.min(low, available);
  const battle = fight(count);
  const losses = count - (battle.attackerRemaining.FIGHTER ?? 0);
  const haul = Math.min(loot, battle.cargo);
  if (!loot) warnings.push("No exposed resources in this report.");
  if (!r.buildings) warnings.push("Buildings unseen. Shields may reduce loot.");
  if (count && battle.attackerWon && battle.ratio < suggestedMargin)
    warnings.push("Below the suggested combat margin. Expect heavy losses.");
  const cost = ships.FIGHTER.cost;
  if (battle.attackerWon && losses * total(cost) > haul)
    warnings.push("Replacing projected losses costs more materials than the estimated haul.");
  return {
    warnings,
    nightDefense,
    available,
    count,
    needed: low,
    haul,
    loot,
    losses: r.shipsOnPlanet ? losses : null,
    blocked: !count
      ? "No Fighters at home."
      : !battle.attackerWon
        ? "The available Fighters would not win against the reported forces."
        : undefined,
  };
}

export async function scanRaid(
  userId: string,
  originId: string,
  targetId: string,
  messageId?: string,
) {
  const point = { select: { x: true, y: true } };
  const [origin, target] = await Promise.all([
    prisma.planet.findFirst({
      where: { id: originId, ownerId: userId },
      select: {
        spaceObject: point,
        ships: { where: { type: "FIGHTER" }, select: { count: true } },
      },
    }),
    prisma.planet.findUnique({
      where: { id: targetId },
      select: {
        ownerId: true,
        spaceObject: {
          select: {
            ...point.select,
            conquest: { where: { isActive: true }, select: { id: true } },
          },
        },
      },
    }),
  ]);
  if (!origin || !target || target.ownerId === userId) return { blocked: "Choose another target." };
  const neutral = target.ownerId === "SYSTEM";
  const commander = neutral ? "SYSTEM" : profileKey(target.ownerId);
  const changed = { blocked: "Target or report changed. Scan again before attacking." };
  let report: Observations, observed: Date;
  if (messageId) {
    const message = await prisma.message.findFirst({
      where: { id: messageId, recipientId: userId, senderId: "0", tags: { has: "scan" } },
      select: { body: true, createdAt: true },
    });
    if (!message) return changed;
    const data = JSON.parse(message.body);
    if (
      data.type !== "SCAN_RESULT" ||
      data.target?.id !== targetId ||
      !data.report ||
      (data.owner?.key ?? "SYSTEM") !== commander
    )
      return changed;
    report = data.report;
    observed = new Date(data.report.createdAt ?? message.createdAt);
  } else {
    const scan = await prisma.scanReport.findUnique({
      where: { userId_planetId: { userId, planetId: targetId } },
    });
    const data = scan?.data as (Observations & { ownerId?: string }) | undefined;
    if (!scan || data?.ownerId !== target.ownerId) return changed;
    report = data;
    observed = scan.createdAt;
  }
  if (target.spaceObject.conquest) return { blocked: "Siege in progress. Raids are unavailable." };
  if (await protectionUntil(target.ownerId))
    return { blocked: "This commander has attack protection." };
  const dx = origin.spaceObject.x - target.spaceObject.x;
  const dy = origin.spaceObject.y - target.spaceObject.y;
  const seconds = Math.ceil(Math.hypot(dx, dy) / ships.FIGHTER.distancePerSecond);
  return {
    commander,
    seconds,
    observed,
    ...fighterRaid(report, neutral, origin.ships[0]?.count ?? 0, seconds, observed),
  };
}
