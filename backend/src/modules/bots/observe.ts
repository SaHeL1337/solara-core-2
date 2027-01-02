import { prisma } from "../../lib/prisma";
import { holdings } from "../empire/holdings";
import { licenses } from "../empire/licenses";
import { getObjectsInBounds } from "../map/map.service";
import { surveyStatus } from "../frontier/surveys";
import { reinforced } from "../frontier/encounters";
import { fieldInfo, visibleStock } from "../mining/mining.service";
import { defenseAlerts } from "../fleet/alerts";
import { conquestService } from "../conquest/conquest.service";
import { marketState } from "../market/market";
import { freightState } from "../freight/freight";
import { overview } from "../rifts/overview";
import { constructionQueue } from "../../config/balance";
import { getCalcAvailableBuildings } from "../buildings/buildings.config.service";
import { getCalcAvailableShips } from "../ships/ships.config.service";
import { TechtreeService } from "../techtree/techtree.service";
import type { BotPilot } from "../../generated/prisma";
import type { Memory, Policy } from "./rules";
import { spec } from "../rifts/rules";
import { total, type Ore } from "../mining/rules";
import { encounters, historyMs, rivals } from "./rivals";

type Dossier = {
  ownerId: string;
  times?: Record<string, string>;
  retry?: number;
  failed?: boolean;
  resources?: Ore;
  shipsOnPlanet?: { type: string; count: number }[];
  shipsAway?: { ships: { type: string; count: number }[]; returnAt?: string | null }[];
  buildings?: { type: string; level: number }[];
};

// Whitelist the same public field forecast and dated, private scan sections as
// the map. Raw SpaceObjects (including foreign stock) never reach a proposer.
export function project(
  objects: Awaited<ReturnType<typeof getObjectsInBounds>>,
  id: string,
  now: number,
) {
  const holes = [],
    sites = [],
    fields = [],
    worlds = [];
  for (const o of objects) {
    const pos = { id: o.id, name: o.name, x: o.x, y: o.y };
    if (o.type === "BLACK_HOLE") holes.push(pos);
    if (o.type === "SITE" && o.siteEnds)
      sites.push({
        ...pos,
        kind: o.siteKind,
        ends: +o.siteEnds,
        fighters: o.fighters,
        sentinels: o.sentinels,
        titanium: o.titanium,
        silicate: o.silicate,
        isotope: o.isotope,
        bulwarks: o.bulwarks,
        reinforceAt: o.reinforceAt?.getTime(),
        next: reinforced(o),
      });
    if (o.asteroid)
      fields.push({
        ...pos,
        stock: visibleStock(o, o.asteroid),
        ...fieldInfo(o.asteroid, o, o.incomingFleets, id, now),
      });
    if (!o.planet || o.planet.ownerId === id) continue;
    const report = o.planet.scanReports.find((r) => r.userId === id);
    const raw = report?.data as Dossier | undefined;
    const d = raw?.ownerId === o.planet.ownerId ? raw : undefined;
    worlds.push({
      ...pos,
      owner: o.planet.ownerId,
      lastStand: o.planet.ownerId !== "SYSTEM" && o.planet.owner._count.planets === 1,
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
              buildingsAt: Date.parse(d.times?.buildings ?? "") || 0,
              defense: d.buildings?.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0,
              shield: d.buildings?.find((b) => b.type === "SHIELD_GENERATOR")?.level ?? 0,
              // Only a deep scan of the same vintage can add a returning wing.
              awayKnown:
                !!d.shipsAway &&
                !!d.times?.shipsAway &&
                d.times.shipsAway === d.times.shipsOnPlanet,
              returning:
                d.times?.shipsAway && d.times.shipsAway === d.times.shipsOnPlanet
                  ? (d.shipsAway ?? []).map((f) => ({
                      at: f.returnAt ? Date.parse(f.returnAt) : 0,
                      ships: f.ships,
                    }))
                  : [],
            }
          : undefined,
    });
  }
  return { fields, worlds, sites, holes };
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
  // Inspect the same visible occupation lists as the conquest page. An
  // approaching hostile fleet remains anonymous in size and composition.
  const inspect = [...alerts.sieges, ...alerts.operations.filter((s) => s.failing)]
    .sort((a, b) => +a.resolutionAt - +b.resolutionAt)
    .slice(0, 4);
  const [
    map,
    flights,
    market,
    freight,
    rifts,
    messages,
    occupations,
    surveys,
    deliveries,
    defenses,
  ] = await Promise.all([
    optional("Map", () =>
      getObjectsInBounds(p.x - range, p.x + range, p.y - range, p.y + range, id),
    ),
    prisma.fleetMovement.findMany({
      where: { userId: id, status: { not: "COMPLETED" } },
      select: {
        id: true,
        expeditionSeconds: true,
        missionType: true,
        targetId: true,
        targetOwner: true,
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
      where: {
        recipientId: id,
        senderId: "0",
        createdAt: { gt: new Date(now - 86400000) },
        OR: [{ category: "ATTACK" }, { tags: { has: "combat" } }],
      },
      select: { body: true, createdAt: true },
      take: 24,
      orderBy: { createdAt: "desc" },
    }),
    optional("Siege", () =>
      Promise.all(
        inspect.map(async (s) => {
          const state = await conquestService.getConquestStatus(s.spaceObjectId, id);
          if (state?.id !== s.id) return;
          return {
            id: s.id,
            ships: state.fleets.flatMap((f) => f.ships.map(({ type, count }) => ({ type, count }))),
          };
        }),
      ),
    ),
    research.researched.includes("PROSPECTING")
      ? optional("Surveys", () => surveyStatus(prisma, id, now))
      : undefined,
    optional("Mining history", () =>
      prisma.fleetMovement.findMany({
        where: {
          userId: id,
          originId: p.id,
          missionType: "MINE",
          status: "COMPLETED",
          cargoLimit: { gt: 0 },
          deliveredOre: { not: null },
          returnArrivalTime: { gt: new Date(now - 86400000), lte: new Date(now) },
        },
        orderBy: { returnArrivalTime: "desc" },
        take: 10,
        select: { cargoLimit: true, deliveredOre: true, resources: { select: { amount: true } } },
      }),
    ),
    prisma.message.findMany({
      where: {
        recipientId: id,
        senderId: "0",
        tags: { hasEvery: ["combat", "defense"] },
        createdAt: { gt: new Date(now - historyMs), lte: new Date(now) },
      },
      select: { body: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 64,
    }),
  ]);
  const attacks = encounters(defenses, id, now);
  const local = rivals(
    attacks.filter((event) => event.target === p.id),
    now,
  );
  const raids: number[] = [];
  const battles: {
    at: number;
    x: number;
    y: number;
    attacking: boolean;
    won: boolean;
    meaningful?: boolean;
    lost?: number;
    origin?: string;
  }[] = messages.flatMap((m) => {
    try {
      const b = JSON.parse(m.body);
      if (b.type === "FRONTIER" && Number.isFinite(b.profit) && raids.length < 10)
        raids.push(b.profit);
      if (b.type !== "COMBAT_REPORT" || b.missionType === "SUPPORT") return [];
      const before: { type: string; count: number }[] =
        (b.isAttacker ? b.attackerShipsBefore : b.defenderShipsBefore) ?? [];
      const after = b.isAttacker ? b.attackerShipsAfter : b.defenderShipsAfter;
      const lost = before.reduce(
        (n, h) =>
          n +
          Math.max(0, h.count - (after?.[h.type] ?? 0)) *
            (spec(h.type) ? total(spec(h.type).cost) : 0),
        0,
      );
      if (b.isAttacker && b.missionType === "ATTACK" && raids.length < 10)
        raids.push((b.lootedResources ? total(b.lootedResources) : 0) - lost);
      return [
        {
          lost,
          origin: b.origin?.id as string | undefined,
          at: +m.createdAt,
          x: b.target?.x ?? b.targetX,
          y: b.target?.y ?? b.targetY,
          attacking: !!b.isAttacker,
          meaningful:
            b.missionType === "CONQUER" ||
            lost > 0 ||
            b.totalAttackerOffense >= 5 * spec("FIGHTER").offense,
          won: !b.draw && !!b.isAttacker === !!b.attackerWon,
        },
      ];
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
    occupations: new Map(occupations?.flatMap((s) => (s ? [[s.id, s.ships] as const] : []))),
    license,
    flux: user.flux,
    research,
    builds,
    hulls,
    maxBuildQueue,
    raids,
    deliveries: deliveries ?? [],
    battles,
    rivals: rivals(attacks, now),
    localRival: local.length ? local[0] : undefined,
    ...project(map ?? [], id, now),
    surveyAvailable: !!surveys && surveys.slots.length < surveys.limit,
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
export type View = NonNullable<Awaited<ReturnType<typeof observe>>> & {
  launchAt?: number;
  until?: number;
  strategy?: import("./strategy").Strategy;
};
