import { deferred } from "../jobs/health";
import { workFor, type Work } from "./priorities";
import { freightTarget, remaining, incomingTrades, incomingFleets } from "../resources/arrivals";
import {command,type CommandTx} from "../../lib/command";
import { accountForMarket } from "../market/bookings";
import { storageLimit } from "../resources/storage";
import { prisma } from "../../lib/prisma";
import { holdings, lockHoldings, saveStocks, type Tx } from "../empire/holdings";
import { materials, total, type Ore } from "../mining/rules";
import { getTemplates } from "../templates/templates.service";
import { dispatch, forecast, ore, prepare, travel, type Port } from "./freight";
import type { Freight, Prisma } from "../../generated/prisma";

type Key = (typeof materials)[number];
type Policy = { ids: string[]; role: string; group: string | null };
const canSend = (p: Port) => ["both", "send"].includes(p.p.freightRole);
const canReceive = (p: Port) => ["both", "receive"].includes(p.p.freightRole);
const cost = (port: Port, k: Key) => port.next?.cost[k] ?? 0;
const deficit = (port: Port, k: Key, seconds: number) => {
  const stock = forecast(port, k, seconds);
  const target = cost(port, k);
  return target <= port.p.storageCapacity && stock < target;
};
const overflowing = ({ p }: Port, k: Key) => p[k] > p.storageCapacity * 0.9;
const supply = (port: Port, k: Key, inTransit: boolean) => {
  const p = port.p;
  if (!overflowing(port, k)) {
    // Don't take another tenth every minute during a long flight.
    if (inTransit) return 0;
    return Math.max(0, Math.min(Math.floor(p[k] / 10), p[k] - cost(port, k)));
  }
  return Math.max(0, p[k] - Math.max(Math.ceil(0.75 * p.storageCapacity), cost(port, k)));
};
function demand(port: Port, k: Key, seconds: number) {
  const stock = forecast(port, k, seconds);
  const planned = deficit(port, k, seconds) ? cost(port, k) : 0;
  if (!planned && stock >= port.p.storageCapacity * 0.5) return 0;
  return Math.max(
    0,
    Math.min(storageLimit(port.p, k), Math.max(planned, Math.floor(port.p.storageCapacity * 0.7))) -
      stock,
  );
}

// Spatially sorted lists per material and priority keep the candidate set bounded.
// Once a receiver is supplied it drops out of consideration for that material.
class Recipients {
  private lists = new Map<string, Port[]>();
  constructor(receivers: Port[]) {
    for (const k of materials)
      for (const urgent of [true, false]) {
        const list = receivers.filter((b) => demand(b, k, 0) > 0 && deficit(b, k, 0) === urgent);
        this.lists.set(
          k + urgent,
          list.sort((a, b) => a.p.x - b.p.x || a.p.y - b.p.y),
        );
      }
  }
  nearby(a: Port, k: Key, urgent: boolean) {
    const list = this.lists.get(k + urgent)!;
    let lo = 0,
      hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].p.x < a.p.x) lo = mid + 1;
      else hi = mid;
    }
    const result: Port[] = [];
    for (const direction of [-1, 1]) {
      let i = lo + (direction < 0 ? -1 : 0);
      for (let checked = 0; checked < 12 && i >= 0 && i < list.length; checked++) {
        const b = list[i];
        if (!demand(b, k, 0)) {
          list.splice(i, 1);
          if (i < lo) lo--;
          if (direction < 0) i--;
          checked--;
          continue;
        }
        if (a !== b && demand(b, k, travel(a.p, b.p))) result.push(b);
        i += direction;
      }
    }
    return result;
  }
}

// Inspect a bounded window on either side of the sender for each needed material.
// Score useful cargo first, then let idle hubs run the usual stock balancing pass.
function priorityRoutes(group: Port[], work: Map<string, Work>, busy: Set<string>) {
  const wants = materials.map((k) => group.filter((b) =>
    canReceive(b) && (work.get(b.p.id)?.reserve(k) ?? 0) > b.p[k])
    .sort((a, b) => a.p.x - b.p.x || a.p.y - b.p.y));
  const routes = [];
  for (const a of group) {
    if (!canSend(a) || a.p.siege || !a.level) continue;
    const budget = a.free - Math.ceil(a.limit / 4);
    if (budget <= 0) continue;
    const own = work.get(a.p.id);
    const available = ore((k) => Math.max(0, a.p[k] - (own?.reserve(k) ?? 0) - cost(a, k)));
    const nearby = new Set<Port>();
    wants.forEach((list, i) => {
      if (!available[materials[i]]) return;
      let lo = 0, hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].p.x < a.p.x) lo = mid + 1;
        else hi = mid;
      }
      for (const b of list.slice(Math.max(0, lo - 12), lo + 12)) nearby.add(b);
    });
    for (const b of nearby) {
      if (a === b || busy.has(a.p.id + "/" + b.p.id) || busy.has(b.p.id + "/" + a.p.id)) continue;
      const target = work.get(b.p.id)!;
      const quote = target.shipment(a, b, available, budget);
      if (quote) routes.push({ a, b, target, available, budget, ...quote });
    }
  }
  return routes.sort((left, right) => right.saved - left.saved || left.seconds - right.seconds ||
    left.a.p.id.localeCompare(right.a.p.id) || left.b.p.id.localeCompare(right.b.p.id));
}

export function propose(ports: Port[], active: Freight[], now: Date, userId: string,
                        work = new Map<string, Work>()) {
  const groups = new Map<string, Port[]>();
  const status = new Map<string, string>();
  const outgoing: Prisma.FreightCreateManyInput[] = [];
  const priorities = new Map<string, string>();
  const shipping = new Map<string, Set<Key>>();
  for (const f of active) {
    if (!f.automatic || f.phase !== "OUTBOUND") continue;
    const keys = shipping.get(f.originId) ?? new Set<Key>();
    for (const k of materials) if ((f.cargo as Ore)[k]) keys.add(k);
    shipping.set(f.originId, keys);
  }
  const busy = new Set(
    active.filter((f) => f.phase === "OUTBOUND").map((f) => f.originId + "/" + f.destinationId),
  );
  for (const port of ports) {
    const p = port.p;
    if (p.freightRole === "off") continue;
    if (p.freightGroup && !p.tagIds.includes(p.freightGroup)) {
      status.set(p.id, "No longer in this group");
      continue;
    }
    const group = p.freightGroup ?? "";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(port);
    status.set(p.id, "Waiting for a supplier");
  }
  for (const group of groups.values()) {
    const supplied = new Set<string>();
    for (const { a, b, target, available, budget } of priorityRoutes(group, work, busy)) {
      if (priorities.has(a.p.id) || busy.has(b.p.id + "/" + a.p.id)) continue;
      // Earlier donors may already have funded part or all of these orders.
      const quote = target.shipment(a, b, available, budget);
      if (!quote) continue;
      outgoing.push(dispatch(a, b, quote.cargo, now, userId));
      target.expect(quote.seconds, quote.cargo, true);
      busy.add(a.p.id + "/" + b.p.id);
      supplied.add(b.p.id);
      priorities.set(a.p.id, quote.reason);
      status.set(a.p.id, "Supplying " + quote.reason);
      status.set(b.p.id, "Incoming for " + quote.reason);
    }
    // A second pass must not turn a covered deadline or a late arrival into a refill.
    const candidates = new Recipients(group.filter((p) => canReceive(p) && !work.has(p.p.id)));
    for (const a of group) {
      const p = a.p;
      if (priorities.has(p.id) || supplied.has(p.id)) continue;
      const local = work.get(p.id);
      if (!canSend(a)) {
        if (local) status.set(p.id, materials.some((k) => local.reserve(k) > p[k])
          ? "Waiting for a supplier" : "Production and arrivals cover the next orders");
        else if (!materials.some((k) => demand(a, k, 0))) status.set(p.id, "Stock target met");
        continue;
      }
      const budget = a.free - Math.ceil(a.limit / 4);
      const inTransit = shipping.get(p.id);
      const surplus = ore((k) => Math.max(0, Math.min(
        supply(a, k, !!inTransit?.has(k)), p[k] - (local?.reserve(k) ?? 0) - cost(a, k),
      )));
      let waiting;
      if (p.siege) waiting = "Exports paused during siege";
      else if (!a.level) waiting = "No Trading Hub";
      else if (budget < 100) waiting = "Cargo in use · 25% reserved for manual trips";
      else if (!total(surplus)) {
        if (local && materials.some((k) => local.reserve(k)))
          waiting = "Reserved for local construction or ships";
        else if (materials.some((k) => p[k] > 0 && cost(a, k) >= p[k]))
          waiting = "Reserved for " + a.next?.name;
        else waiting = inTransit ? "Supplies in transit" : "No stock available to share";
      }
      if (waiting) {
        status.set(p.id, waiting);
        continue;
      }
      const nearby = new Set<Port>();
      for (const k of materials)
        if (surplus[k])
          for (const urgent of [true, false])
            for (const candidate of candidates.nearby(a, k, urgent)) nearby.add(candidate);
      const routes = [...nearby]
        .map((b) => {
          const seconds = travel(p, b.p);
          const wanted = ore((k) => {
            const amount = Math.min(surplus[k], demand(b, k, seconds));
            if (!amount || overflowing(a, k)) return amount;
            // Sharing should never reverse the stock gap and invite a return shipment.
            const gap = p[k] - forecast(b, k, seconds);
            return Math.max(0, Math.min(amount, Math.floor(gap / 2)));
          });
          const priority = materials.some((k) => wanted[k] && deficit(b, k, seconds));
          return { b, seconds, priority, wanted };
        })
        .sort((l, r) => Number(r.priority) - Number(l.priority) || l.seconds - r.seconds);
      status.set(p.id, local && materials.some((k) => local.reserve(k) >= p[k] && p[k] > 0)
        ? "Reserved for local construction or ships"
        : "No matching shortage after incoming cargo and production");
      for (const { b, seconds, wanted } of routes) {
        if (busy.has(b.p.id + "/" + p.id) || busy.has(p.id + "/" + b.p.id)) continue;
        if (!total(wanted)) continue;
        // Proportional shares keep a small hub from repeatedly shipping only titanium.
        const fraction = Math.min(1, budget / total(wanted));
        const cargo = ore((k) => Math.floor(wanted[k] * fraction));
        if (total(cargo) < 100 && !materials.some((k) => cargo[k] && deficit(b, k, seconds)))
          continue;
        outgoing.push(dispatch(a, b, cargo, now, userId));
        busy.add(p.id + "/" + b.p.id);
        status.set(p.id, "Sent to " + b.p.name);
        break; // One combined automatic departure per origin per check.
      }
    }
  }
  return { outgoing, status, priorities };
}

async function serialize(tx: Tx, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 7821))`;
}
async function account(tx: Tx, userId: string) {
  const u = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      freightPaused: true,
      freightCheck: true,
      researchedNodes: { where: { nodeId: "AUTO_FREIGHT" } },
    },
  });
  if (!u.researchedNodes.length) throw new Error("Research Automated Freight first.");
  return u;
}

export async function pause(userId: string, paused: boolean) {
  if (typeof paused !== "boolean") throw new Error("Choose pause or resume.");
  return prisma.$transaction(async (tx) => {
    await serialize(tx, userId);
    await account(tx, userId);
    const enabled = await tx.planet.count({
      where: { ownerId: userId, freightRole: { not: "off" } },
    });
    return tx.user.update({
      where: { id: userId },
      data: { freightPaused: paused, freightCheck: !paused && enabled ? new Date() : null },
      select: { freightPaused: true },
    });
  });
}

// Preview and execution use the same projections. Only worker checks spend stock.
export async function balance(userId: string, change?: Policy, preview = false, outer?:CommandTx) {
  if (
    change &&
    (!Array.isArray(change.ids) ||
      !change.ids.length ||
      change.ids.some((i) => typeof i !== "string" || !i) ||
      new Set(change.ids).size !== change.ids.length ||
      !["off", "send", "receive", "both"].includes(change.role) ||
      !(change.group === null || (typeof change.group === "string" && change.group.length > 0)))
  )
    throw new Error("Choose planets, a freight group and a role.");
  return command(outer,
    async (tx) => {
      if (!preview) await serialize(tx, userId);
      const user = await account(tx, userId);
      if (!change && (user.freightPaused || !user.freightCheck || +user.freightCheck > Date.now()))
        return;
      const enabled = await tx.planet.findMany({
        where: { ownerId: userId, freightRole: { not: "off" } },
        select: { id: true },
      });
      const ids = [...new Set([...enabled.map((p) => p.id), ...(change?.ids ?? [])])];
      if (!preview && ids.length) await lockHoldings(tx, userId, ids);
      const now = new Date();
      const { rows, owner } = await holdings(userId, tx, ids, now);
      if (rows.length !== ids.length) throw new Error("Planet selection changed.");
      const selected = new Set(change?.ids);
      if (change) {
        for (const p of rows)
          if (selected.has(p.id)) {
            p.freightRole = change.role;
            p.freightGroup = change.role === "off" ? null : change.group;
            if (p.freightGroup && !p.tagIds.includes(p.freightGroup))
              throw new Error("All selected planets must belong to this group.");
          }
      }
      const active = await tx.freight.findMany({ where: { userId, dueAt: { not: null } } });
      const plans = await getTemplates(userId, tx);
      const ports = await accountForMarket(tx, prepare(rows, plans, active), now);
      const work = workFor(ports, plans, owner, now);
      const seconds = (at: number) => Math.max(0, Math.ceil((at - +now) / 1000));
      for (const trip of active)
        work.get(freightTarget(trip))?.expect(seconds(+trip.dueAt!), remaining(trip));
      // Count expected market cargo for planning only. It never blocks a manual delivery.
      const byId = new Map(ports.map((port) => [port.p.id, port]));
      const loads = await incomingTrades(tx, userId, ids);
      if (work.size) loads.push(...await incomingFleets(tx, userId, [...work.keys()]));
      for (const { planet, cargo, at } of loads) {
        work.get(planet)?.expect(seconds(at), cargo);
        const port = byId.get(planet);
        if (port) for (const k of materials) port.inbound[k] += cargo[k];
      }
      const { outgoing, status, priorities } = propose(ports, active, now, userId, work);
      if (change) {
        if (!preview) {
          await tx.planet.updateMany({
            where: { ownerId: userId, id: { in: change.ids } },
            data: {
              freightRole: change.role,
              freightGroup: change.role === "off" ? null : change.group,
              freightStatus: change.role === "off" ? null : "Waiting for first check",
            },
          });
          await tx.user.update({
            where: { id: userId },
            data: { freightCheck: status.size && !user.freightPaused ? now : null },
          });
        }
        const relevant = outgoing.filter(
          (o) => selected.has(o.originId) || selected.has(o.destinationId),
        );
        return {
          paused: user.freightPaused,
          count: relevant.length,
          examples: relevant.slice(0, 5).map((o) => ({
            origin: o.origin,
            destination: o.destination,
            cargo: o.cargo,
            reason: priorities.get(o.originId),
          })),
          waiting: status.get(change.ids[0]),
        };
      }
      if (outgoing.length) {
        const sources = new Set(outgoing.map((o) => o.originId));
        await saveStocks(
          tx,
          rows.filter((p) => sources.has(p.id)),
          now,
        );
        await tx.freight.createMany({ data: outgoing });
      }
      const notes = rows
        .filter((p) => p.freightStatus !== status.get(p.id))
        .map((p) => ({ id: p.id, note: status.get(p.id) }));
      if (notes.length)
        await tx.$executeRaw`UPDATE "Planet" p SET "freightStatus"=s.note
      FROM jsonb_to_recordset(${JSON.stringify(notes)}::jsonb) s(id text,note text) WHERE p.id=s.id`;
      await tx.user.update({
        where: { id: userId },
        data: { freightCheck: status.size ? new Date(+now + 60000) : null },
      });
    },
    { timeout: 20000 },
  );
}

export async function balanceDue() {
  const due = await prisma.user.findMany({
    where: { freightCheck: { lte: new Date() }, freightPaused: false },
    orderBy: { freightCheck: "asc" },
    take: 10,
    select: { id: true },
  });
  for (const u of due) {
    try {
      await balance(u.id);
    } catch (e) {
      deferred("settlement");
      console.error("Freight check deferred", e);
      await prisma.user.updateMany({
        where: { id: u.id, freightCheck: { lte: new Date() } },
        data: { freightCheck: new Date(Date.now() + 60000) },
      });
    }
  }
}
