import { deferred } from "../jobs/health";
import { reportFlags } from "../messages/activity";
import { Prisma, Asteroid } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { visibleTo } from "../frontier/visibility";
import {
  analyze,
  delay,
  discovery,
  collapseThreshold,
  forecastDepletion,
  oreDemand,
  empty,
  equipment,
  extract,
  materials,
  minute,
  Ore,
  recoveryMs,
  nearlyEmpty,
  idleExpiry,
  recoverDebris,
  take,
  total,
} from "./rules";

type Tx = Prisma.TransactionClient;
type Unit = { type: string; count: number };
const active = ["EN_ROUTE", "OPERATING"] as const;
export async function lockField(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Asteroid" WHERE id=${id} FOR UPDATE`;
  return tx.asteroid.findUnique({ where: { id }, include: { object: true } });
}
export async function miningOrder(tx: Tx, id: string, userId: string, ships: Record<string, number>) {
  const field = await lockField(tx, id);
  if (!field || field.depletedAt) throw new Error("This field is depleted. Choose another asteroid.");
  // A worker tick may still be pending. Orders placed after depletion cannot claim debris.
  const now = Date.now();
  const flights = await tx.fleetMovement.findMany({
    where: {
      ...fieldFleets.where, targetId: id, recovery: false,
      OR: [{ userId }, { status: "OPERATING" }, { arrivalTime: { lte: new Date(now) } }],
    },
    select: fieldFleets.select,
  });
  const info = fieldInfo(field, field.object, flights, userId, now);
  // Overdue arrivals can have exhausted the field already, but they contribute
  // to a rival’s future forecast only once they are actually operating.
  const uncredited = flights.reduce((sum, f) => sum + oreDemand(commitment(f, now), now), 0);
  if (uncredited >= info.available)
    throw new Error("This field is depleted. Choose another asteroid.");
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    include: { researchedNodes: true },
  });
  const tech = user.researchedNodes.map((t) => t.nodeId);
  const models = equipment(tech, user.playerClass);
  let miningRate = 0,
    cargoLimit = 0;
  for (const [type, count] of Object.entries(ships)) {
    if (!(type === "MINER" || type === "EXCAVATOR") || !Number.isSafeInteger(count) || count <= 0)
      throw new Error("Send mining vessels only.");
    miningRate += models[type].rate * count;
    cargoLimit += models[type].capacity * count;
  }
  if (field.object.siteKind === "WRECK" && tech.includes("SALVAGE")) miningRate = Math.round(miningRate * 1.5);
  if (!miningRate || cargoLimit > 2147483647) throw new Error("Invalid mining fleet size.");
  return {
    miningRate,
    cargoLimit,
    miningGrade: field.object.siteKind ? -1 : field.rarity,
    discoveryWeight: (tech.includes("ANALYSIS") ? 3 : 2) * (field.rarity === 5 ? 2 : 1),
    expiresAt: info.expiresAt,
    depletion: info.depletion,
  };
}
type Cargo = { type: string; amount: number };
export function loadOre(resources: Cargo[]) {
  const load = empty();
  for (const r of resources) {
    const k = r.type.toLowerCase() as keyof Ore;
    if (materials.includes(k)) load[k] += r.amount;
  }
  return load;
}
type Summary = {
  recovery: boolean;
  status: string;
  miningRate: number;
  cargoLimit: number;
  userId: string;
  ships: Unit[];
  resources: Cargo[];
  arrivalTime: Date;
};
const hardDeadline = (field: Asteroid) =>
  field.rarity === 5 || ["Salvage", "Cache"].includes(field.composition);
function commitment(f: Summary, now: number) {
  const credited = total(loadOre(f.resources));
  // Legacy flights receive the same defaults as settlement.
  const miners = f.ships.find((s) => s.type === "MINER")?.count ?? 0;
  const rate = f.miningRate || 250 * miners;
  const start = Math.max(now, +f.arrivalTime);
  return {
    rate,
    room: Math.max(0, (f.cargoLimit || 1000 * miners) - credited),
    start,
    // Preserve fractional progress and unpaid ticks in ore × milliseconds
    // without publishing a working fleet's arrival time or credited cargo.
    carry: (start - +f.arrivalTime) * rate - credited * minute,
  };
}
function workingFleets<T extends Summary>(field: Asteroid, flights: T[]) {
  return flights.filter((f) => !field.depletedAt && f.status === "OPERATING" && !f.recovery);
}
export function fieldInfo(
  field: Asteroid,
  stock: Ore,
  flights: Summary[],
  viewer: string | undefined,
  now = Date.now(),
) {
  const available = field.depletedAt ? 0 : Math.max(0, total(stock) - field.reserve);
  const working = workingFleets(field, flights);
  const inbound = flights.filter(
    (f) => !field.depletedAt && f.status === "EN_ROUTE" && f.userId === viewer && !f.recovery,
  );
  const rate = working.reduce((n, f) => n + f.miningRate, 0);
  const miners = working.reduce((n, f) => n + f.ships.reduce((sum, s) => sum + s.count, 0), 0);
  const demand = [...working, ...inbound].map((f) => commitment(f, now));
  const depletion = forecastDepletion(available, demand, collapseThreshold(field), now);
  return {
    composition: field.composition,
    rarity: field.rarity,
    initial: field.initial - field.reserve,
    available,
    fleets: working.length,
    committed: inbound.length > 0 || working.some((f) => f.userId === viewer),
    contested: working.some((f) => f.userId !== viewer),
    miners,
    rate,
    commanders: new Set(working.map((f) => f.userId)).size,
    depletedAt: field.depletedAt,
    expiresAt: hardDeadline(field) ? field.expiresAt : null,
    depletion,
    demand,
  };
}
export function visibleStock(s: Ore, field?: Asteroid | null) {
  const copy = { titanium: s.titanium, silicate: s.silicate, isotope: s.isotope };
  if (field?.depletedAt) return empty();
  if (field) take(copy, field.reserve);
  return copy;
}
const fieldFleets = {
  where: { missionType: "MINE", status: { in: [...active] } },
  select: {
    userId: true,
    recovery: true,
    status: true,
    miningRate: true,
    cargoLimit: true,
    arrivalTime: true,
    ships: { select: { type: true, count: true } },
    resources: { select: { type: true, amount: true } },
  },
} satisfies Prisma.FleetMovementFindManyArgs;
// Limit map and bot inputs at the query boundary too. Settlement reads every flight.
export function visibleFieldFleets(viewer?: string) {
  return {
    where: {
      missionType: "MINE",
      recovery: false,
      OR: [{ status: "OPERATING" }, ...(viewer ? [{ status: "EN_ROUTE" as const, userId: viewer }] : [])],
    },
    select: fieldFleets.select,
  } satisfies Prisma.FleetMovementFindManyArgs;
}
export async function settle(
  tx: Tx,
  id: string,
  at: Date,
  recall?: { userId: string; fleetId: string },
) {
  const field = await lockField(tx, id);
  if (!field) return false;
  const { object: o } = field;
  const stock = { titanium: o.titanium, silicate: o.silicate, isotope: o.isotope };
  // Belts and temporary sites have hard deadlines. A flight to a normal field protects it from idle rotation.
  const belt = hardDeadline(field);
  const expired = !!field.expiresAt && +field.expiresAt <= +at;
  const until = belt && expired ? +field.expiresAt! : +at;
  const fleets = await tx.fleetMovement.findMany({
    where: { targetId: id, status: { in: [...active] }, missionType: "MINE" },
    include: { ships: true, resources: true },
    orderBy: [{ arrivalTime: "asc" }, { id: "asc" }],
  });
  const selected = recall && fleets.find((f) => f.id === recall.fleetId && f.userId === recall.userId);
  if (recall && (!selected || selected.recovery || +selected.arrivalTime > +at)) return false;
  const rigs = fleets.map((f) => {
    const count = f.ships.find((s) => s.type === "MINER")?.count ?? 0;
    return {
      ...f,
      originalRecovery: f.recovery,
      load: loadOre(f.resources),
      miningRate: f.miningRate || 250 * count,
      cargoLimit: f.cargoLimit || 1000 * count,
    };
  });
  let depleted = field.depletedAt;
  if (!depleted) {
    const exhausted = extract(stock, field.reserve, rigs, until);
    const mining = rigs.some(
      (r) => +r.arrivalTime <= until && r.id !== selected?.id && total(r.load) < r.cargoLimit,
    );
    const collapse = exhausted === null && !mining && nearlyEmpty(field, stock);
    const rotate = !belt && expired && !rigs.length && total(stock) === field.initial;
    if (collapse) {
      recoverDebris(
        stock,
        rigs.filter((r) => +r.arrivalTime > until),
        field.reserve,
      );
    }
    if (exhausted !== null || collapse || rotate || (belt && expired)) {
      depleted = new Date(exhausted ?? until);
      await tx.asteroid.update({
        where: { id },
        data: {
          depletedAt: depleted,
          // A surveyed cache keeps its signal slot until the discovery window
          // ends. Battle wrecks have no slot and retire as soon as fleets leave.
          respawnAt: o.siteSlot || o.leadOwnerId
            ? field.expiresAt
            : o.siteKind || rotate
              ? depleted
              : new Date(+depleted + delay(field.rarity)),
        },
      });
    } else if (!belt && field.expiresAt && (expired || total(stock) < field.initial)) {
      // Postpone rotation while miners travel. If recalled in transit the field still rotates.
      const expiresAt = total(stock) === field.initial ? idleExpiry(at) : null;
      await tx.asteroid.update({ where: { id }, data: { expiresAt } });
    }
    await tx.spaceObject.update({ where: { id }, data: depleted ? empty() : stock });
  }
  // Measure competition on this particular field, before respawn can remove it.
  // Late debris recovery is not extraction. A rival that filled its holds before
  // launch does not count even when the worker settles both trips in one tick.
  const extracted = rigs.filter(r=>!r.recovery && total(r.load)>total(loadOre(r.resources)));
  for (const r of rigs) {
    const contested = !r.miningContested && extracted.some(other =>
      other.userId!==r.userId &&
      +other.arrivalTime < +r.arrivalTime + r.cargoLimit * minute / r.miningRate &&
      +other.arrivalTime + total(other.load) * minute / other.miningRate > +r.startTime
    );
    const stored = loadOre(r.resources);
    for (const k of materials) {
      if (r.load[k] === stored[k]) continue;
      const existing = r.resources.find((t) => t.type === k.toUpperCase());
      if (existing)
        await tx.fleetResource.update({ where: { id: existing.id }, data: { amount: r.load[k] } });
      else
        await tx.fleetResource.create({
          data: { fleetMovementId: r.id, type: k.toUpperCase(), amount: r.load[k] },
        });
    }
    const arrived = +r.arrivalTime <= +at;
    const done = r.recovery
      ? +at >= +r.arrivalTime + recoveryMs
      : !!depleted || total(r.load) >= r.cargoLimit || selected?.id === r.id;
    const status = !arrived ? "EN_ROUTE" : done ? "RETURNING" : "OPERATING";
    if (contested || status !== r.status || r.recovery !== r.originalRecovery) {
      await tx.fleetMovement.update({
        where: { id: r.id },
        data: {
          status,
          miningContested: contested || r.miningContested,
          recovery: r.recovery,
          miningRate: r.miningRate,
          cargoLimit: r.cargoLimit,
          ...(status === "RETURNING"
            ? {
                departedAt: at,
                returnArrivalTime: new Date(+at + Math.max(0, +r.arrivalTime - +r.startTime)),
              }
            : {}),
        },
      });
    }
  }
  return true;
}
export async function recallMining(userId: string, fleetId: string) {
  const fleet = await prisma.fleetMovement.findFirst({
    where: { id: fleetId, userId, missionType: "MINE", status: "OPERATING" },
  });
  if (!fleet?.targetId) return false;
  return prisma.$transaction((tx) => settle(tx, fleet.targetId!, new Date(), { userId, fleetId }), {
    timeout: 30000,
  });
}
export async function initializeFieldTimers() {
  // Existing deposits predate idle rotation. Schedule them independently to avoid a mass reset.
  await prisma.$executeRaw`
    UPDATE "Asteroid" a SET "expiresAt" = CURRENT_TIMESTAMP + (30 + random() * 30) * INTERVAL '1 minute'
    FROM "SpaceObject" o WHERE o.id = a.id AND a.rarity < 5
      AND a."depletedAt" IS NULL AND a."expiresAt" IS NULL
      AND o.titanium + o.silicate + o.isotope = a.initial`;
  const partial = await prisma.asteroid.findMany({
    where: { rarity: { lt: 5 }, depletedAt: null, expiresAt: null },
    include: { object: true },
  });
  for (const field of partial) {
    if (nearlyEmpty(field, field.object)) {
      await prisma.$transaction((tx) => settle(tx, field.id, new Date()));
    }
  }
}

export async function advanceMining(now = new Date()) {
  const [working, expired] = await Promise.all([
    prisma.fleetMovement.findMany({
      where: {
        missionType: "MINE",
        status: { in: [...active] },
        arrivalTime: { lte: now },
        targetId: { not: null },
      },
      distinct: ["targetId"],
      select: { targetId: true },
    }),
    prisma.asteroid.findMany({
      where: { expiresAt: { lte: now }, depletedAt: null },
      select: { id: true },
    }),
  ]);
  for (const id of new Set([...working.map((r) => r.targetId!), ...expired.map((r) => r.id)])) {
    try {
      await prisma.$transaction((tx) => settle(tx, id, now), { timeout: 30000 });
    } catch (e) {
      deferred("production");
      console.error("Mining tick failed", id, e);
    }
  }
}
export async function deliver(
  tx: Tx,
  fleet: {
    id: string;
    userId: string;
    targetX: number | null;
    targetY: number | null;
    resources: Cargo[];
    discoveryWeight: number;
    cargoLimit: number;
    recovery: boolean;
    miningGrade: number;
    miningContested: boolean;
  },
  addition: Ore,
  { id, name, x, y }: { id: string; name: string; x: number; y: number },
) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${fleet.userId} FOR UPDATE`;
  const u = await tx.user.findUniqueOrThrow({
    where: { id: fleet.userId },
    select: { discoveryProgress: true, analysisStage: true, analysisPoints: true },
  });
  const collected = loadOre(fleet.resources);
  const { points, flux: jackpot } = discovery(
    u.discoveryProgress,
    total(collected),
    fleet.discoveryWeight,
  );
  const study = analyze(
    u.analysisStage,
    u.analysisPoints,
    total(collected) * fleet.discoveryWeight,
  );
  const flux = jackpot + study.flux;
  await tx.user.update({
    where: { id: fleet.userId },
    data: {
      discoveryProgress: points,
      analysisPoints: study.points,
      analysisStage: study.stage,
      flux: { increment: flux },
    },
  });
  const delivered = total(addition);
  await tx.fleetMovement.update({
    where: { id: fleet.id },
    data: { minedFlux: flux, deliveredOre: delivered },
  });
  let title = fleet.recovery ? "Debris recovered" : "Mining delivery";
  let message: string | undefined;
  if (!total(collected)) {
    title = "Miners returned empty";
    message = fleet.recovery
      ? "The field was depleted and no debris could be recovered."
      : "The fleet returned before it could collect any ore.";
  } else if (!delivered) {
    title = "Mining cargo lost · storage full";
    message = "There was no storage space for the returning cargo.";
  } else if (delivered < total(collected)) {
    title = "Storage overflow · " + (total(collected) - delivered).toLocaleString("de-DE") + " ore lost";
  } else {
    title += " · " + delivered.toLocaleString("de-DE") + " ore";
  }
  await tx.message.create({
    data: {
      recipientId: fleet.userId,
      senderId: "0",
      category: "MINING",
      ...reportFlags(["mining", "report"], delivered > 0 && delivered === total(collected)),
      title: title + (flux ? " · +" + flux + " Flux" : ""),
      body: JSON.stringify({
        type: "MINING_DELIVERY",
        message,
        planet: { id, name, x, y },
        contested: fleet.miningContested,
        collected,
        addition,
        flux,
        grade: fleet.miningGrade,
        recovery: fleet.recovery,
        capacity: fleet.cargoLimit,
        x: fleet.targetX,
        y: fleet.targetY,
      }),
    },
  });
}

// Share working fleets. Only the viewer gets their own travel and recovery details.
export async function miningOverview(id: string, viewer: string) {
  const site = await prisma.spaceObject.findUnique({
    where: { id, type: "ASTEROID", ...visibleTo(viewer) },
    select: {
      name: true,
      x: true,
      y: true,
      titanium: true,
      silicate: true,
      isotope: true,
      asteroid: true,
      incomingFleets: {
        where: {
          missionType: "MINE",
          OR: [
            { status: "OPERATING", recovery: false },
            { status: { in: [...active, "RETURNING"] }, userId: viewer },
          ],
        },
        select: {
          ...fieldFleets.select,
          id: true,
          user: { select: { displayName: true } },
          origin: { select: { name: true } },
          returnArrivalTime: true,
        },
        orderBy: { arrivalTime: "asc" },
      },
    },
  });
  if (!site?.asteroid) return null;
  const { demand, ...field } = fieldInfo(site.asteroid, site, site.incomingFleets, viewer);
  const players = new Map<
    string,
    { name: string; mine: boolean; miners: number; excavators: number; rate: number }
  >();
  for (const f of workingFleets(site.asteroid, site.incomingFleets)) {
    const entry = players.get(f.userId) ?? {
      name: f.user.displayName || "Commander",
      mine: f.userId === viewer,
      miners: 0,
      excavators: 0,
      rate: 0,
    };
    for (const s of f.ships) {
      if (s.type === "MINER") entry.miners += s.count;
      if (s.type === "EXCAVATOR") entry.excavators += s.count;
    }
    entry.rate += f.miningRate;
    players.set(f.userId, entry);
  }
  const own = site.incomingFleets
    .filter((f) => f.userId === viewer)
    .map(({ user, userId, ...f }) => ({ ...f, resources: f.status === "EN_ROUTE" ? [] : f.resources }));
  return {
    name: site.name,
    x: site.x,
    y: site.y,
    ...visibleStock(site, site.asteroid),
    field,
    own,
    players: [...players.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || b.rate - a.rate),
  };
}
