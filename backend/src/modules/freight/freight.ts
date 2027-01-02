import { activeRouteNames } from "./routeNames";
import { arrivals, freightTarget, remaining } from "../resources/arrivals";
import { command, type CommandTx } from "../../lib/command";
import { loseMarket } from "../market/settlement";
import { accountForMarket } from "../market/bookings";
import { storageLimit } from "../resources/storage";
import { randomUUID } from "node:crypto";
import type { Freight, Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { getBuildingConfig } from "../buildings/buildings.config.service";
import { holdings, lockHoldings, saveStocks, type Tx, type World } from "../empire/holdings";
import { assignment, nextUpgrade, type Plan } from "../empire/orders";
import { empty, materials, total, type Ore } from "../mining/rules";
import { getTemplates } from "../templates/templates.service";
import { freightReport, publish, type ShippingReport } from "./reports";

export const capacity = (level: number) => 1000 * Math.round(50 * (1.2 ** level - 1));
type Location = { x: number; y: number; fastFreight?: boolean };
const handling = 30,
  secondsPerLy = 15,
  fastMultiplier = 2;
export const maximumRange = (seconds: number) =>
  ((seconds - handling) * fastMultiplier) / secondsPerLy;
export const travel = (a: Location, b: Location) =>
  handling +
  Math.ceil(
    (Math.hypot(a.x - b.x, a.y - b.y) * secondsPerLy) / (a.fastFreight ? fastMultiplier : 1),
  );
export const ore = (fn: (k: keyof Ore) => number): Ore => ({
  titanium: fn("titanium"),
  silicate: fn("silicate"),
  isotope: fn("isotope"),
});
function planned(p: World, plans: Plan[]) {
  const plan = assignment(p, plans);
  const type = plan && nextUpgrade(p, plan);
  if (!type) return null;
  const level = (p.buildings[type] || 0) + p.construction.filter((b) => b.type === type).length + 1;
  const config = getBuildingConfig(type, level - 1, level);
  if (level > config.maxLevel) return null;
  return { name: config.name + " " + level, cost: ore((k) => config.cost[k]) };
}

export function prepare(rows: World[], plans: Plan[], trips: Freight[]) {
  const ports = rows.map((p) => {
    const level = p.buildings.TRADING_HUB || 0;
    return {
      p,
      level,
      limit: capacity(level),
      free: capacity(level),
      marketCargo: 0,
      inbound: empty(),
      next: planned(p, plans),
      firstReturn: null as Date | null,
    };
  });
  const index = new Map(ports.map((port) => [port.p.id, port]));
  for (const f of trips) {
    const sender = index.get(f.originId);
    if (sender) {
      sender.free -= total(f.cargo as Ore);
      if (!sender.firstReturn || sender.firstReturn > f.returnsAt) sender.firstReturn = f.returnsAt;
    }
    const id = freightTarget(f), cargo = remaining(f);
    const receiver = index.get(id);
    if (receiver) {
      for (const k of materials) receiver.inbound[k] += cargo[k];
    }
  }
  return ports;
}
export type Port = ReturnType<typeof prepare>[number];
export const forecast = ({ p, inbound }: Port, k: keyof Ore, seconds: number) =>
  p[k] + inbound[k] + Math.floor((p.production[k] * seconds) / 3600);

function summary({ p, level, limit, free, marketCargo, inbound, next, firstReturn }: Port) {
  return {
    id: p.id,
    name: p.name,
    planetType: p.planetType,
    level,
    limit,
    free,
    inbound,
    next,
    firstReturn,
    stock: ore((k) => p[k]),
    storage: p.storageCapacity,
    marketCargo,
    marketRoom: p.marketRoom,
    fastFreight: p.fastFreight,
    production: p.production,
    siege: p.siege,
    role: p.freightRole,
    group: p.freightGroup,
    status: p.freightStatus,
  };
}

export async function freightState(userId: string, from: string, to: string) {
  const ids = [...new Set([from, to].filter(Boolean))];
  if (!from) throw new Error("Choose an origin.");
  const now = new Date();
  const [{ rows }, plans, trips, recent, settings] = await Promise.all([
    holdings(userId, prisma, ids, now),
    getTemplates(userId),
    prisma.freight.findMany({
      where: {
        userId,
        dueAt: { not: null },
        OR: [{ originId: { in: ids } }, { destinationId: { in: ids } }],
      },
      orderBy: { dueAt: "asc" },
    }),
    prisma.freight.findMany({
      where: { userId, dueAt: null, OR: [{ originId: from }, { destinationId: from }] },
      orderBy: { launchedAt: "desc" },
      take: 8,
    }),
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { freightPaused: true, freightCheck: true },
    }),
  ]);
  if (rows.length !== ids.length)
    throw new Error("Planet selection changed. Choose your planets again.");
  const ports = await accountForMarket(prisma, prepare(rows, plans, trips), now);
  const origin = ports.find((b) => b.p.id === from)!;
  const destination = ports.find((b) => b.p.id === to);
  const active = trips.filter((f) => f.originId === from || f.destinationId === from);
  await activeRouteNames(active, []);
  const forecast = await arrivals(userId, active.map(freightTarget), now);
  return {
    now,
    origin: summary(origin),
    destination: destination && summary(destination),
    seconds: destination ? travel(origin.p, destination.p) : 0,
    active: active.map(t => ({...t, overflow: forecast.warning(t.id)})),
    recent,
    ...settings,
  };
}

export function dispatch(
  a: Port,
  b: Port,
  cargo: Ore,
  now: Date,
  userId: string,
  requestId?: string,
): Prisma.FreightCreateManyInput {
  if (a.p.id === b.p.id) throw new Error("Choose two different planets.");
  if (a.p.siege) throw new Error("Exports are paused during a siege.");
  if (!a.level) throw new Error("Build a Trading Hub at the origin first.");
  if (total(cargo) > a.free) throw new Error("Not enough free cargo space.");
  for (const k of materials) {
    if (cargo[k] > a.p[k]) throw new Error("Not enough " + k + " at the origin.");
    if (cargo[k] > Math.max(0, storageLimit(b.p, k) - b.p[k] - b.inbound[k]))
      throw new Error("Not enough room for " + k + " after inbound deliveries.");
    a.p[k] -= cargo[k];
    b.inbound[k] += cargo[k];
  }
  a.free -= total(cargo);
  const ms = travel(a.p, b.p) * 1000,
    arrivesAt = new Date(+now + ms);
  return {
    userId,
    originId: a.p.id,
    destinationId: b.p.id,
    origin: a.p.name,
    destination: b.p.name,
    cargo,
    automatic: !requestId,
    requestId: requestId ?? randomUUID(),
    launchedAt: now,
    arrivesAt,
    returnsAt: new Date(+now + 2 * ms),
    dueAt: arrivesAt,
  };
}

export async function send(
  userId: string,
  input: { from: string; to: string; requestId: string; cargo: Ore }, outer?: CommandTx) {
  const { from, to, requestId, cargo } = input;
  if (
    ![from, to, requestId].every((v) => typeof v === "string" && v.length && v.length <= 100) ||
    from === to
  )
    throw new Error("Choose two different planets and a valid order.");
  if (
    !cargo ||
    materials.some((k) => !Number.isSafeInteger(cargo[k]) || cargo[k] < 0) ||
    !total(cargo)
  )
    throw new Error("Choose positive cargo using whole units.");
  return command(outer, async (tx) => {
    const ids = [from, to];
    await lockHoldings(tx, userId, ids);
    const previous = await tx.freight.findUnique({
      where: { userId_requestId: { userId, requestId } },
    });
    if (previous) {
      if (
        previous.originId !== from ||
        previous.destinationId !== to ||
        materials.some((k) => (previous.cargo as Ore)[k] !== cargo[k])
      )
        throw new Error("This order was already used.");
      if (previous.dueAt) await activeRouteNames([previous], [], tx);
      return previous;
    }
    const now = new Date();
    const { rows } = await holdings(userId, tx, ids, now);
    const trips = await tx.freight.findMany({
      where: {
        userId,
        dueAt: { not: null },
        OR: [{ originId: { in: ids } }, { destinationId: to }],
      },
    });
    const ports = await accountForMarket(tx, prepare(rows, [], trips), now);
    const a = ports.find((i) => i.p.id === from)!,
      b = ports.find((i) => i.p.id === to)!;
    const data = dispatch(
      a,
      b,
      ore((k) => cargo[k]),
      now,
      userId,
      requestId,
    );
    await saveStocks(tx, [a.p], now);
    return tx.freight.create({ data });
  });
}

export async function recall(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const f = await tx.freight.findFirst({ where: { id, userId, phase: "OUTBOUND" } });
    if (!f) throw new Error("Shipment is no longer outbound.");
    const now = new Date(),
      back = new Date(+now + Math.max(0, +now - +f.launchedAt));
    const updated = await tx.freight.updateMany({
      where: { id, userId, phase: "OUTBOUND", arrivesAt: { gt: now } },
      data: { phase: "RETURNING", reason: "Recalled", returnsAt: back, dueAt: back },
    });
    if (!updated.count) throw new Error("The convoy already reached its destination.");
    return { returnsAt: back };
  });
}

// Invalidate in the ownership transaction, even if the same commander retakes the planet.
export async function losePort(tx: Tx, id: string, now: Date) {
  await loseMarket(tx, [id], now);
  const lost = await tx.freight.updateManyAndReturn({
    where: { originId: id, dueAt: { not: null } },
    data: { phase: "LOST", reason: "Origin lost", dueAt: null },
  });
  const diverted = await tx.$queryRaw<Freight[]>`UPDATE "Freight" SET phase='RETURNING',reason='Destination lost',
    "returnsAt"=LEAST("returnsAt",${now}::timestamp + (${now}::timestamp - "launchedAt")),
    "dueAt"=LEAST("returnsAt",${now}::timestamp + (${now}::timestamp - "launchedAt"))
    WHERE "destinationId"=${id} AND phase='OUTBOUND' RETURNING *`;
  await publish(tx, [...lost, ...diverted].flatMap((f) => freightReport(f, remaining(f))));
}

// Settle production through the event time, not through the next worker poll.
// Never rewind a planet already synchronized by another economic action.
function accrue(p: World, at: Date) {
  const elapsed = +at - +p.updatedAt;
  if (elapsed <= 0) return;
  for (const k of materials) {
    p[k] = Math.max(
      p[k],
      Math.min(storageLimit(p, k), p[k] + (elapsed * p.production[k]) / 3600000),
    );
  }
  p.updatedAt = at;
}
function unload(p: World, cargo: Ore, at: Date) {
  accrue(p, at);
  return ore((k) => {
    const n = Math.max(0, Math.min(storageLimit(p, k) - Math.floor(p[k]), cargo[k]));
    p[k] += n;
    return n;
  });
}

// Lock the same planet/stock rows as manual orders before claiming due work.
// Work in chronological batches so return cargo cannot be credited twice.
export async function settleFreight(now = new Date()) {
  const due = await prisma.freight.findMany({
    where: { dueAt: { lte: now } },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }],
    take: 250,
    select: { id: true, userId: true, originId: true, destinationId: true },
  });
  const groups = new Map<string, typeof due>();
  for (const item of due) {
    const batch = groups.get(item.userId) ?? [];
    batch.push(item);
    groups.set(item.userId, batch);
  }
  for (const [userId, batch] of groups)
    await prisma.$transaction(
      async (tx) => {
        const ids = [...new Set(batch.flatMap((f) => [f.originId, f.destinationId]))];
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT p.id FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id WHERE p."ownerId"=${userId} AND p.id=ANY(${ids}::text[]) ORDER BY p.id FOR UPDATE OF p,s`;
        const tripIds = batch.map((f) => f.id);
        const trips = await tx.$queryRaw<
          Freight[]
        >`SELECT * FROM "Freight" WHERE id=ANY(${tripIds}::text[]) AND "dueAt"<=${now} ORDER BY "dueAt",id FOR UPDATE`;
        if (!trips.length) return;
        if (!locked.length) {
          const lost = await tx.freight.updateManyAndReturn({
            where: { id: { in: trips.map((t) => t.id) } },
            data: { phase: "LOST", reason: "Origin lost", dueAt: null },
          });
          await publish(tx, lost.flatMap((f) => freightReport(f, remaining(f))));
          return;
        }
        const settledAt = new Date(Math.max(+now, Date.now()));
        const { rows } = await holdings(
          userId,
          tx,
          locked.map((p) => p.id),
          new Date(0),
        );
        const worlds = new Map(rows.map((p) => [p.id, p]));
        const changed = new Set<World>();
        const reports: ShippingReport[] = [];
        // If both legs elapsed during downtime, run the return at its original time.
        const events = trips.flatMap((f) =>
          f.phase === "OUTBOUND" && f.returnsAt <= now && worlds.has(f.originId)
            ? [
                { f, at: f.dueAt! },
                { f, at: f.returnsAt },
              ]
            : [{ f, at: f.dueAt! }],
        );
        events.sort((a, b) => +a.at - +b.at);
        for (const { f, at } of events) {
          const home = worlds.get(f.originId),
            target = worlds.get(f.destinationId);
          if (!home) {
            const lost = await tx.freight.update({
              where: { id: f.id },
              data: { phase: "LOST", reason: "Origin lost", dueAt: null },
            });
            reports.push(...freightReport(lost, remaining(f)));
            continue;
          }
          if (f.phase === "OUTBOUND") {
            const delivered = target ? unload(target, f.cargo as Ore, at) : empty();
            if (target && total(delivered)) changed.add(target);
            const reason = !target
              ? "Destination lost"
              : total(delivered) < total(f.cargo as Ore)
                ? "Destination full"
                : null;
            Object.assign(f, { phase: "RETURNING", delivered, reason });
            reports.push(...freightReport(f, remaining(f)));
            if (f.returnsAt > now)
              await tx.freight.update({
                where: { id: f.id },
                data: { phase: "RETURNING", delivered, reason, dueAt: f.returnsAt },
              });
          } else {
            const cargo = remaining(f),
              returned = unload(home, cargo, at);
            reports.push(...freightReport(f, cargo, returned));
            if (total(returned)) changed.add(home);
            const reason =
              total(returned) < total(cargo)
                ? [f.reason, "Overflow at home"].filter(Boolean).join(" · ")
                : f.reason;
            await tx.freight.update({
              where: { id: f.id },
              data: {
                phase: "COMPLETE",
                delivered: (f.delivered as Ore | null) ?? empty(),
                returned,
                reason,
                dueAt: null,
              },
            });
          }
        }
        for (const p of changed) {
          accrue(p, settledAt);
          for (const k of materials) p[k] = Math.floor(p[k]);
        }
        await saveStocks(tx, [...changed], settledAt);
        await publish(tx, reports);
      },
      { timeout: 15000 },
    );
}
