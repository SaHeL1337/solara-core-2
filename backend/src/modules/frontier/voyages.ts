import { fieldInfo, visibleFieldFleets } from "../mining/mining.service";
import type { FleetMovement, FleetShip, SpaceObject } from "../../generated/prisma";
import type { CommandTx } from "../../lib/command";
import { prisma } from "../../lib/prisma";
import { profileKey } from "../users/names";
import { delay } from "../chronicle/archive";
import type { Unit } from "../combat/engine";
import { release } from "../conquest/siege";
import { equipment, materials, minute, total, type Ore } from "../mining/rules";
import { distance, spec } from "../rifts/rules";
import { getShipConfig } from "../ships/ships.config.service";
import { regions, stageOf } from "./regions";
import { exclusiveUntil, openPoint, salvage } from "./sites";
import { creditDiscovery } from "./finds";
import { fighterPlan } from "./pirates";
import {
  podCapacity,
  cargo,
  encounter,
  limitFor,
  manifest,
  roles,
  routes,
  suggest,
  weather,
  type Manifest,
} from "./expedition";

async function training(tx: CommandTx, userId: string) {
  const u = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { playerClass: true, researchedNodes: { select: { nodeId: true } } },
  });
  const tech = u.researchedNodes.map((n) => n.nodeId);
  const available = roles.filter((t) => {
    const ship = getShipConfig(t, 1);
    return (
      (!ship.allowedClasses || ship.allowedClasses.includes(u.playerClass ?? "")) &&
      !ship.requiredTech?.some((k) => !tech.includes(k))
    );
  });
  return { tech, available, playerClass: u.playerClass };
}
async function orders(tx: CommandTx, userId: string) {
  return tx.fleetMovement.findMany({
    where: {
      userId,
      missionType: "EXPLORE",
      expeditionSeconds: { gt: 0 },
      status: { not: "COMPLETED" },
    },
    select: { startTime: true, operateAt: true, arrivalTime: true, returnArrivalTime: true },
  });
}
export async function planExpedition(
  tx: CommandTx,
  userId: string,
  originId: string,
  target: string,
  units: Unit[],
  mode: unknown = "RECON",
  expected?: unknown,
) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
  const { tech, available, playerClass } = await training(tx, userId);
  const route = routes.find((r) => r.id === mode);
  if (!route || (route.tech && !tech.includes(route.tech)))
    throw Error("Research this expedition first.");
  if (!units.some((u) => u.type === "SCANNER") || units.some((u) => !available.includes(u.type)))
    throw Error("Send a Scanner with eligible mining ships or escorts.");
  if ((await orders(tx, userId)).length >= limitFor(tech))
    throw Error("Wait for an expedition to return.");
  const origin = await tx.spaceObject.findUniqueOrThrow({
    where: { id: originId },
    select: { system: { select: { development: true } } },
  });
  const stage = stageOf(origin.system?.development ?? 0);
  const expedition = manifest(route, target, Date.now(), tech, playerClass, stage);
  if (expected !== undefined && expected !== expedition.condition)
    throw Error("Conditions changed. Review the expedition.");
  return {
    expedition,
    expeditionSeconds: route.minutes * 60,
    encounter: "EXPEDITION",
    encounterStage: stage,
  };
}
export async function preview(userId: string, originId: string, targetId: string) {
  const [origin, target, crew, active] = await Promise.all([
    prisma.planet.findFirst({
      where: { id: originId, ownerId: userId },
      include: {
        spaceObject: { include: { system: { select: { development: true } } } },
        ships: true,
      },
    }),
    prisma.spaceObject.findFirst({ where: { id: targetId, type: "BLACK_HOLE" } }),
    training(prisma, userId),
    orders(prisma, userId),
  ]);
  if (!origin || !target) return null;
  const { tech, available, playerClass } = crew;
  const home = Object.fromEntries(
    origin.ships
      .filter((s) => available.includes(s.type) && s.count > 0)
      .map((s) => [s.type, s.count]),
  );
  const stage = stageOf(origin.spaceObject.system?.development ?? 0);
  const ready = active.map(
    (f) => f.returnArrivalTime?.getTime() ?? +f.arrivalTime + (+f.operateAt! - +f.startTime),
  );
  const rigs = equipment(tech, playerClass);
  return {
    ...weather(targetId, Date.now()),
    playerClass,
    pod: podCapacity(stage),
    busyUntil: active.length >= limitFor(tech) ? Math.min(...ready) : null,
    ships: Object.entries(home).map(([type, count]) => ({
      type,
      count,
      capacity: type === "MINER" || type === "EXCAVATOR" ? rigs[type].capacity : 0,
      name: spec(type).name,
      seconds: Math.ceil(distance(origin.spaceObject, target) / spec(type).distancePerSecond),
    })),
    choices: routes
      .filter((r) => !r.tech || tech.includes(r.tech))
      .map((r) => ({
        id: r.id,
        name: r.name,
        risk: r.risk,
        minutes: r.minutes,
        ships: suggest(r, home, stage),
      })),
  };
}

type Flight = FleetMovement & { ships: FleetShip[] };
export async function resolveExpedition(tx: CommandTx, f: Flight, random = Math.random) {
  const m = f.expedition as Manifest;
  const result = encounter(m, f.ships, random);
  for (const l of result.losses) {
    const ship = f.ships.find((s) => s.type === l.type)!;
    await tx.fleetShip.update({ where: { id: ship.id }, data: { count: { decrement: l.count } } });
    await release(tx, f.originId, l.type, l.count);
  }
  const depart = new Date(+f.arrivalTime + result.extraMinutes * minute);
  await tx.fleetMovement.update({
    where: { id: f.id },
    data: {
      status: "RETURNING",
      expedition: { ...m, result },
      departedAt: depart,
      returnArrivalTime: new Date(+depart + (+f.operateAt! - +f.startTime)),
      resources: {
        create: materials
          .filter((k) => result.stock[k] > 0)
          .map((k) => ({ type: k.toUpperCase(), amount: result.stock[k] })),
      },
    },
  });
}

const delivered = (userId: string) => ({
  userId,
  missionType: "EXPLORE" as const,
  encounter: "EXPEDITION",
  status: "COMPLETED" as const,
  deliveredOre: { not: null },
});
export async function expeditionStats(userId: string) {
  const stats = await prisma.fleetMovement.aggregate({
    where: delivered(userId),
    _count: true,
    _sum: { deliveredOre: true, encounterFlux: true },
    _max: { deliveredOre: true, encounterFlux: true },
  });
  return {
    count: stats._count,
    materials: stats._sum.deliveredOre ?? 0,
    flux: stats._sum.encounterFlux ?? 0,
    best: stats._max.deliveredOre ?? 0,
    bestFlux: stats._max.encounterFlux ?? 0,
  };
}

export async function deliverExpedition(
  tx: CommandTx,
  f: Flight,
  origin: SpaceObject,
  received: Ore,
  lost: Record<string, number>,
) {
  const m = f.expedition as Manifest & { result: ReturnType<typeof encounter> };
  const r = m.result;
  const now = new Date();
  const [pilot] = await tx.$queryRaw<
    { displayName: string }[]
  >`SELECT "displayName" FROM "User" WHERE id=${f.userId} FOR UPDATE`;
  const prior = await tx.fleetMovement.aggregate({
    where: delivered(f.userId),
    _max: { deliveredOre: true, encounterFlux: true },
  });

  let discovery, publicAt, expiresAt;
  if (r.belt) {
    const point = await openPoint(tx, origin, 8, 18);
    if (point) {
      publicAt = exclusiveUntil(origin, point, false, now);
      const data = salvage(cargo(15000 * regions[m.stage].ore), "Uncharted belt", "VEIN", publicAt);
      const site = await tx.spaceObject.create({
        data: {
          ...point,
          ...data,
          publicAt,
          regionStage: m.stage,
          discoveredBy: f.userId,
          discoveryOrigin: origin.id,
        },
      });
      discovery = site.id;
      expiresAt = data.siteEnds;
    } else {
      r.story = "The belt was unreachable. Its survey data was converted into Flux.";
      r.flux += 2;
    }
  }
  const record =
    total(received) > (prior._max.deliveredOre ?? 0)
      ? "Largest haul"
      : r.flux > (prior._max.encounterFlux ?? 0)
        ? "Most Flux"
        : null;
  if (r.flux) await creditDiscovery(tx, f.userId, r.flux);
  await tx.fleetMovement.update({
    where: { id: f.id },
    data: { deliveredOre: total(received), encounterFlux: r.flux },
  });
  const planet = { id: f.targetId, name: "Black hole", x: f.targetX!, y: f.targetY! };
  const route = routes.find((v) => v.id === m.mode)!;
  if (r.exceptional)
    await tx.chronicle.create({
      data: {
        kind: "expedition",
        target: f.targetId ?? f.id,
        name: planet.name,
        x: planet.x,
        y: planet.y,
        started: f.startTime,
        ended: now,
        publish: new Date(+now + delay),
        outcome: r.title,
        loot: total(received),
        tier: r.flux,
        attacker: profileKey(f.userId),
        defender: "",
        names: {
          attacker: { key: profileKey(f.userId), name: pilot.displayName || "Commander" },
          route: route.name,
          condition: m.condition,
        },
      },
    });
  await tx.message.create({
    data: {
      senderId: "0",
      recipientId: f.userId,
      category: "EXPLORE",
      tags: ["report", "frontier"],
      title: "Expedition · " + r.title,
      body: JSON.stringify({
        type: "FRONTIER",
        planet,
        message: r.story,
        received,
        lost,
        flux: r.flux,
        discovery,
        publicAt,
        expiresAt,
        voyage: {
          route: route.name,
          minutes: route.minutes,
          condition: m.condition,
          record,
          home: origin.name,
        },
        attack: f.ships.map((s) => ({
          type: s.type,
          count: s.count + (r.losses.find((l) => l.type === s.type)?.count ?? 0),
          left: s.count,
        })),
      }),
    },
  });
}

export async function discoveries(userId: string, id?: string) {
  const now = new Date();
  const finds = await prisma.spaceObject.findMany({
    where: {
      id,
      discoveredBy: userId,
      siteEnds: { gt: now },
      siteKind: { not: "SPENT" },
      NOT: { asteroid: { depletedAt: { not: null } } },
    },
    orderBy: { siteEnds: "asc" },
    take: 8,
    include: {
      asteroid: true,
      incomingFleets: {
        where: {
          OR: [
            visibleFieldFleets(userId).where,
            { userId, status: { in: ["EN_ROUTE", "OPERATING"] }, missionType: "ATTACK" },
          ],
        },
        select: visibleFieldFleets(userId).select,
      },
    },
  });
  if (!finds.length) return [];
  const origins = await prisma.planet.findMany({
    where: {
      id: { in: finds.flatMap((o) => (o.discoveryOrigin ? [o.discoveryOrigin] : [])) },
      ownerId: userId,
    },
    include: { spaceObject: true, ships: true },
  });
  const { tech, playerClass, available } = await training(prisma, userId);
  const rigs = equipment(tech, playerClass);
  return finds.flatMap((site) => {
    const origin = origins.find((o) => o.id === site.discoveryOrigin);
    if (!origin) return [];
    const count = (type: string) =>
      available.includes(type) ? (origin.ships.find((s) => s.type === type)?.count ?? 0) : 0;
    const pirate = site.siteKind === "PIRATE";
    const ships: Record<string, number> = {};
    let expectedLosses = 0;
    if (pirate) {
      const plan = fighterPlan(site, count("FIGHTER"));
      expectedLosses = plan?.losses ?? 0;
      if (plan && plan.profit > 0 && plan.count <= count("FIGHTER")) ships.FIGHTER = plan.count;
    } else {
      let demand = total(site);
      for (const k of ["EXCAVATOR", "MINER"] as const) {
        const n = Math.min(count(k), Math.ceil(demand / rigs[k].capacity));
        if (n > 0) {
          ships[k] = n;
          demand -= n * rigs[k].capacity;
        }
      }
    }
    const seconds = Math.max(
      0,
      ...Object.keys(ships).map((t) =>
        Math.ceil(distance(origin.spaceObject, site) / spec(t).distancePerSecond),
      ),
    );
    return [
      {
        id: site.id,
        name: site.name,
        x: site.x,
        y: site.y,
        materials: total(site),
        origin: origin.spaceObject.name,
        originId: origin.id,
        ships,
        seconds,
        underway: site.incomingFleets.some((f) => f.userId === userId),
        depletion: site.asteroid
          ? fieldInfo(site.asteroid, site, site.incomingFleets, userId, +now).depletion
          : null,
        pirate,
        expectedLosses,
        expires: site.siteEnds,
        publicAt: site.publicAt,
      },
    ];
  });
}
