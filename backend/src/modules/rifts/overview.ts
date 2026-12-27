import { prisma } from "../../lib/prisma";
import {
  distance,
  eligible,
  finishTime,
  life,
  shield,
  stageLength,
  strength,
  tiers,
  defensePower,
} from "./rules";

const position = { id: true, x: true, y: true, name: true };
export async function overview(userId: string, planetId?: string) {
  const now = new Date();
  const [user, origin, holes, history, defenses] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        riftJoinedAt: true,
        planets: {
          select: {
            spaceObject: { select: position },
            ships: true,
            buildings: { where: { type: "PLANETARY_DEFENSE" } },
          },
        },
      },
    }),
    planetId ? prisma.spaceObject.findUnique({ where: { id: planetId }, select: position }) : null,
    prisma.wormhole.findMany({
      where: { isClosed: false },
      include: { spaceObject: { select: position } },
    }),
    prisma.riftContribution.findMany({
      where: { userId, closedAt: { not: null } },
      select: { reward: true, tier: true, solo: true, work: true },
    }),
    prisma.riftRaid.count({ where: { ownerId: userId, result: "REPELLED" } }),
  ]);
  const ids = holes.map((w) => w.id);
  const [entries, fleets, raids] = await Promise.all([
    prisma.riftContribution.findMany({
      where: { wormholeId: { in: ids } },
      include: { user: { select: { displayName: true } } },
    }),
    prisma.fleetMovement.findMany({
      where: { targetId: { in: ids }, status: { in: ["HOLDING", "EN_ROUTE"] } },
      select: {
        targetId: true,
        status: true,
        userId: true,
        arrivalTime: true,
        ships: true,
        user: { select: { displayName: true } },
      },
    }),
    prisma.riftRaid.findMany({ where: { wormholeId: { in: ids }, result: null } }),
  ]);
  const targets = await prisma.spaceObject.findMany({
    where: { id: { in: raids.map((r) => r.targetId) } },
    select: position,
  });
  const protectedUntil = user ? new Date(+user.riftJoinedAt + shield) : null;
  const data = holes
    .map((w) => {
      const level = w.threatLevel;
      const rules = tiers[level - 1];
      const forces = fleets.filter((f) => f.targetId === w.id);
      const participants = entries.filter((e) => e.wormholeId === w.id);
      const progress = participants.reduce((n, e) => n + e.work, 0);
      const commanders = Array.from(new Set([...forces, ...participants].map((f) => f.userId)))
        .map((id) => {
          const held = forces.filter((f) => f.userId === id);
          const entry = participants.find((e) => e.userId === id);
          return {
            mine: userId === id,
            name: (held[0] ?? entry).user.displayName || "Commander",
            strength: held.reduce((n, f) => n + (f.status === "HOLDING" ? strength(f.ships) : 0), 0),
            inbound: held
              .filter((f) => f.status === "EN_ROUTE")
              .reduce((n, f) => n + strength(f.ships), 0),
            share: progress ? (entry?.work ?? 0) / progress : 0,
            qualified: !!entry && eligible(entry),
          };
        })
        .sort((a, b) => b.share - a.share || b.strength - a.strength);
      const power = commanders.reduce((n, c) => n + c.strength, 0);
      const colonies =
        user?.planets
          .filter((p) => distance(w.spaceObject, p.spaceObject) <= rules.radius)
          .map((p) => p.spaceObject.name) ?? [];
      return {
        ...w.spaceObject,
        threatLevel: level,
        phase: rules.name,
        radius: rules.radius,
        pool: rules.pool,
        distance: origin ? Math.round(distance(origin, w.spaceObject) * 10) / 10 : 0,
        colonies,
        commanders,
        power,
        progress,
        joined: forces.some((f) => f.userId === userId),
        advancesAt: new Date(+w.openedAt + (level === 5 ? life : stageLength * level)),
        nextWaveAt: w.nextWaveAt,
        closesAt: finishTime(+w.openedAt, +now, progress, power),
        raids: raids
          .filter((r) => r.wormholeId === w.id)
          .flatMap((r) => {
            const target = targets.find((t) => t.id === r.targetId);
            const mine = user?.planets.find((p) => p.spaceObject.id === r.targetId);
            return target
              ? [
                  {
                    id: r.id,
                    target,
                    launchedAt: r.launchedAt,
                    arrivesAt: r.arrivesAt,
                    strength: r.strength,
                    mine: !!mine,
                    defense: mine ? defensePower(mine.ships, mine.buildings[0]?.level ?? 0) : undefined,
                  },
                ]
              : [];
          }),
      };
    })
    .sort((a, b) => a.distance - b.distance);
  const victories = history.filter((h) => h.reward > 0);
  return {
    data,
    serverTime: now,
    protectedUntil,
    profile: {
      closures: victories.length,
      defenses,
      flux: history.reduce((s, c) => s + c.reward, 0),
      highest: Math.max(0, ...victories.map((h) => h.tier ?? 0)),
      solo: victories.some((h) => h.tier === 5 && h.solo),
      assists: victories.filter((h) => !h.solo).length,
    },
  };
}
