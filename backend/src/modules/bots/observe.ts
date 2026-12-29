import { prisma } from "../../lib/prisma";
import { holdings } from "../empire/holdings";
import { licenses } from "../empire/licenses";
import { getObjectsInBounds } from "../map/map.service";
import { fieldInfo, visibleStock } from "../mining/mining.service";
import { defenseAlerts } from "../fleet/alerts";
import { marketState } from "../market/market";
import { freightState } from "../freight/freight";
import { overview } from "../rifts/overview";
import { constructionQueue } from "../../config/balance";
import { getCalcAvailableBuildings } from "../buildings/buildings.config.service";
import { getCalcAvailableShips } from "../ships/ships.config.service";
import { TechtreeService } from "../techtree/techtree.service";
import type { BotPilot } from "../../generated/prisma";
import type { Memory, Policy } from "./rules";
import type { Ore } from "../mining/rules";

type Dossier = {
  ownerId: string;
  times?: Record<string, string>;
  retry?: number;
  failed?: boolean;
  resources?: Ore;
  shipsOnPlanet?: { type: string; count: number }[];
  buildings?: { type: string; level: number }[];
};

// Whitelist the same public field forecast and dated, private scan sections as
// the map. Raw SpaceObjects (including foreign stock) never reach a proposer.
export function project(
  objects: Awaited<ReturnType<typeof getObjectsInBounds>>,
  id: string,
  now: number,
) {
  const fields = [],
    worlds = [];
  for (const o of objects) {
    const pos = { id: o.id, name: o.name, x: o.x, y: o.y };
    if (o.asteroid)
      fields.push({
        ...pos,
        stock: visibleStock(o, o.asteroid),
        ...fieldInfo(o.asteroid, o, o.incomingFleets, now),
      });
    if (!o.planet || o.planet.ownerId === id) continue;
    const report = o.planet.scanReports.find((r) => r.userId === id);
    const raw = report?.data as Dossier | undefined;
    const d = raw?.ownerId === o.planet.ownerId ? raw : undefined;
    worlds.push({
      ...pos,
      owner: o.planet.ownerId,
      protected: o.protected,
      siege: o.conquest?.isActive ? o.conquest.id : null,
      report:
        d && report
          ? {
              at: +report.createdAt,
              retry: d.retry,
              failed: d.failed,
              resources: d.resources,
              stockAt: Date.parse(d.times?.resources ?? "") || 0,
              ships: d.shipsOnPlanet,
              fleetAt: Date.parse(d.times?.shipsOnPlanet ?? "") || 0,
              defense: d.buildings?.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0,
            }
          : undefined,
    });
  }
  return { fields, worlds };
}

export async function observe(bot: BotPilot, policy: Policy, now: number) {
  const { id } = bot,
    memory = bot.memory as Memory;
  const alerts = await defenseAlerts(id);
  let page = await prisma.planet.findMany({
    where: { ownerId: id },
    select: { id: true },
    orderBy: { id: "asc" },
    take: 24,
    skip: memory.cursor ?? 0,
  });
  if (!page.length && memory.cursor)
    page = await prisma.planet.findMany({
      where: { ownerId: id },
      select: { id: true },
      orderBy: { id: "asc" },
      take: 24,
    });
  const ids = [
    ...new Set(
      alerts.sieges
        .map((c) => c.spaceObjectId)
        .concat(
          alerts.incoming.map((c) => c.target.id),
          alerts.raids.map((c) => c.target.id),
          page.map((p) => p.id),
        ),
    ),
  ].slice(0, 32);
  const [{ rows }, research, license, user] = await Promise.all([
    holdings(id, prisma, ids, new Date(now)),
    TechtreeService.getTechtree(id),
    licenses(id),
    prisma.user.findUniqueOrThrow({
      where: { id },
      select: { flux: true, isSetupComplete: true, isNpc: true, isDefeated: true },
    }),
  ]);
  if (!user.isNpc || user.isDefeated || !user.isSetupComplete || !rows.length) return null;
  // One anonymous probe should never pin an empire’s military at home.
  for (const row of rows)
    row.incoming =
      alerts.incoming.filter((i) => i.target.id === row.id && i.missionType !== "SCAN").length +
      alerts.raids.filter((r) => r.target.id === row.id).length;
  const p = rows[(memory.index ?? 0) % rows.length];
  const range = Math.max(policy.range, 52);
  const other = rows.filter((q) => q.id !== p.id).sort((a, b) => a.storage - b.storage)[0];
  const faults: string[] = [];
  async function optional<T>(name: string, fn: () => Promise<T>) {
    try {
      return await fn();
    } catch {
      faults.push(name);
      return undefined;
    }
  }
  const [map, flights, market, freight, rifts, messages] = await Promise.all([
    optional("Map", () =>
      getObjectsInBounds(p.x - range, p.x + range, p.y - range, p.y + range, id),
    ),
    prisma.fleetMovement.findMany({
      where: { userId: id, status: { not: "COMPLETED" } },
      select: {
        id: true,
        missionType: true,
        targetId: true,
        originId: true,
        status: true,
        arrivalTime: true,
        returnArrivalTime: true,
      },
      orderBy: { startTime: "desc" },
      take: 100,
    }),
    p.buildings.TRADING_HUB ? optional("Trade", () => marketState(id, p.id)) : undefined,
    other ? optional("Freight", () => freightState(id, p.id, other.id)) : undefined,
    optional("Rift", () => overview(id, p.id)),
    prisma.message.findMany({
      where: { recipientId: id, category: "ATTACK", createdAt: { gt: new Date(now - 86400000) } },
      select: { body: true, createdAt: true },
      take: 24,
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const battles = messages.flatMap((m) => {
    try {
      const b = JSON.parse(m.body);
      return b.type === "COMBAT_REPORT"
        ? [
            {
              at: +m.createdAt,
              x: b.targetX,
              y: b.targetY,
              attacking: !!b.isAttacker,
              won: !!b.attackerWon,
            },
          ]
        : [];
    } catch {
      return [];
    }
  });
  const planned: Record<string, number> = {};
  for (const c of p.construction) planned[c.type] = (planned[c.type] || 0) + 1;
  const { maxBuildQueue } = constructionQueue(research.researched);
  const builds = getCalcAvailableBuildings(p.buildings, planned, research.researched);
  const hulls = getCalcAvailableShips(
    p.buildings.SHIPYARD ?? 0,
    research.researched,
    research.playerClass,
  );
  return {
    p,
    rows,
    now,
    alerts,
    license,
    flux: user.flux,
    research,
    builds,
    hulls,
    maxBuildQueue,
    battles,
    ...project(map ?? [], id, now),
    flights,
    market,
    freight,
    rifts: rifts?.data ?? [],
    faults,
    policy,
    memory,
    style: bot.style,
    routine: bot.routine,
    turn: bot.turn,
    id,
  };
}
export type View = NonNullable<Awaited<ReturnType<typeof observe>>>;
