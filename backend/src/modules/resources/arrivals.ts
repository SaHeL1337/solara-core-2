import type { Tx } from "../empire/holdings";
import type { Freight } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { empty, materials, total, type Ore } from "../mining/rules";
import { planetProduction, productionOwner } from "./production";
import { storageLimit } from "./storage";

export function remaining(f: Pick<Freight, "cargo" | "delivered">) {
  const cargo = empty();
  for (const k of materials)
    cargo[k] = (f.cargo as Ore)[k] - ((f.delivered as Ore | null)?.[k] ?? 0);
  return cargo;
}
export function freightTarget(f: Pick<Freight, "phase" | "originId" | "destinationId">) {
  return f.phase === "OUTBOUND" ? f.destinationId : f.originId;
}

type Load = { id: string; planet: string; at: number; cargo: Ore };
type Warning = { planet: string; amounts: Partial<Ore> };

function add(cargo: Ore, type: string, amount: number) {
  const key = type.toLowerCase();
  for (const k of materials) if (k === key) cargo[k] += amount;
}

export async function incomingTrades(tx: Tx, userId: string, ids: string[]): Promise<Load[]> {
  const trades = await tx.marketOffer.findMany({
    where: {
      phase: "TRANSIT",
      OR: [
        { makerId: userId, sourceId: { in: ids } },
        { takerId: userId, targetId: { in: ids } },
      ],
    },
    select: {
      id: true,
      makerId: true,
      sourceId: true,
      targetId: true,
      arrivesAt: true,
      give: true,
      want: true,
      giveAmount: true,
      wantAmount: true,
    },
  });
  return trades.map((t) => {
    const seller = userId === t.makerId;
    const cargo = empty();
    add(cargo, seller ? t.want : t.give, seller ? t.wantAmount : t.giveAmount);
    return { id: t.id, planet: seller ? t.sourceId : t.targetId!, at: +t.arrivesAt!, cargo };
  });
}

export async function incomingFleets(tx: Tx, userId: string, ids: string[]): Promise<Load[]> {
  const fleets = await tx.fleetMovement.findMany({
    where: {
      userId,
      originId: { in: ids },
      status: "RETURNING",
      returnArrivalTime: { not: null },
    },
    select: {
      id: true,
      originId: true,
      returnArrivalTime: true,
      resources: { select: { type: true, amount: true } },
    },
  });
  return fleets.map((f) => {
    const cargo = empty();
    for (const r of f.resources) add(cargo, r.type, r.amount);
    return { id: f.id, planet: f.originId!, at: +f.returnArrivalTime!, cargo };
  });
}

// Read only this commander's destinations. Forecast all known loads, including
// rows hidden by filters or pagination. No forecasting data is used as a lock.
export async function arrivals(userId: string, targets: string[], now = new Date()) {
  const ids = [...new Set(targets)];
  const warnings = new Map<string, Warning>();
  const rooms = new Map<string, (at: number, k: keyof Ore) => number>();
  const names = new Map<string, string>();
  const result = {
    listing: (planet: string, key: string, amount: number) => {
      const room = rooms.get(planet);
      const k = materials.find((m) => m === key);
      if (!room || !k) return;
      const excess = amount - room(+now, k);
      if (excess > 0) return { planet: names.get(planet)!, amounts: { [k]: excess } };
    },
    warning: (id: string) => warnings.get(id),
    room: (id: string, at: number, k: keyof Ore) => rooms.get(id)?.(at, k),
  };
  if (!ids.length) return result;
  const [planets, trades, trips, fleets] = await Promise.all([
    prisma.planet.findMany({
      where: { ownerId: userId, id: { in: ids } },
      select: {
        id: true,
        storageCapacity: true,
        marketRoom: true,
        buildings: { select: { type: true, level: true } },
        owner: productionOwner,
        spaceObject: {
          select: { name: true, titanium: true, silicate: true, isotope: true, updatedAt: true },
        },
      },
    }),
    incomingTrades(prisma, userId, ids),
    prisma.freight.findMany({
      where: {
        userId,
        dueAt: { not: null },
        OR: [
          { destinationId: { in: ids }, phase: "OUTBOUND" },
          { originId: { in: ids }, phase: "RETURNING" },
        ],
      },
      select: {
        id: true,
        dueAt: true,
        originId: true,
        destinationId: true,
        phase: true,
        cargo: true,
        delivered: true,
      },
    }),
    incomingFleets(prisma, userId, ids),
  ]);

  const loads = new Map<string, Load[]>();
  function schedule(item: Load) {
    if (!total(item.cargo)) return;
    if (!loads.has(item.planet)) loads.set(item.planet, []);
    loads.get(item.planet)!.push(item);
  }
  for (const trade of trades) schedule(trade);
  for (const t of trips) {
    schedule({ id: t.id, planet: freightTarget(t), at: +t.dueAt!, cargo: remaining(t) });
  }
  for (const fleet of fleets) schedule(fleet);

  for (const p of planets) {
    const s = p.spaceObject;
    names.set(p.id, s.name);
    const { production } = planetProduction(p.buildings, p.owner);
    const scheduled = loads.get(p.id) ?? [];
    scheduled.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    const prior = empty();
    // With no spending assumed, once a tank fills it stays full. Count
    // earlier cargo once, and cap the predicted loss at the load itself.
    const free = (at: number, k: keyof Ore, incoming: number) => {
      const elapsed = Math.max(0, Math.max(at, +now) - +s.updatedAt);
      return Math.max(
        0,
        storageLimit(p, k) - s[k] - Math.floor((production[k] * elapsed) / 3600000) - incoming,
      );
    };
    for (const load of scheduled) {
      const amounts: Partial<Ore> = {};
      for (const k of materials) {
        const excess = load.cargo[k] - free(load.at, k, prior[k]);
        if (excess > 0) amounts[k] = excess;
        prior[k] += load.cargo[k];
      }
      if (Object.keys(amounts).length) warnings.set(load.id, { planet: s.name, amounts });
    }
    rooms.set(p.id, (at, k) => {
      let incoming = 0;
      for (const load of scheduled) {
        if (load.at > at) break;
        incoming += load.cargo[k];
      }
      return free(at, k, incoming);
    });
  }
  return result;
}
