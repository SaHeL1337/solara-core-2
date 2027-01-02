import { activeRouteNames } from "./routeNames";
import { arrivals, freightTarget } from "../resources/arrivals";
import { prisma } from "../../lib/prisma";
import { activeOffers, receipt } from "../market/receipts";
import { total, type Ore } from "../mining/rules";
import { capacity } from "./freight";

// Only the selected planet's active work belongs in the overview. Never fetch
// public offers, past trades or freight for the whole empire on a state poll.
export async function tradingActivity(userId: string, planetId: string, level: number) {
  const now = new Date();
  const [shipments, offers] = await Promise.all([
    prisma.freight.findMany({
      where: {
        userId,
        dueAt: { not: null },
        OR: [{ originId: planetId }, { destinationId: planetId }],
      },
      select: {
        id: true,
        originId: true,
        destinationId: true,
        origin: true,
        destination: true,
        phase: true,
        automatic: true,
        reason: true,
        cargo: true,
        delivered: true,
        launchedAt: true,
        arrivesAt: true,
        returnsAt: true,
        dueAt: true,
      },
      orderBy: { dueAt: "asc" },
    }),
    activeOffers(userId, planetId, now),
  ]);
  await activeRouteNames(shipments, offers);
  const forecast = await arrivals(
    userId,
    [
      ...shipments.map(freightTarget),
      ...(offers.some((f) => f.phase === "TRANSIT" || f.phase === "OPEN") ? [planetId] : []),
    ],
    now,
  );
  const trades = offers.map((f) => ({
    ...receipt(f, userId),
    overflow:
      f.phase === "OPEN"
        ? forecast.listing(planetId, f.want, f.wantAmount)
        : forecast.warning(f.id),
  }));
  const limit = capacity(level);
  let marketCargo = 0,
    transportCargo = 0;
  let firstReturn: Date | null = null;
  for (const t of trades) {
    if (t.send === "flux") continue;
    marketCargo += t.sendAmount;
    if (t.back && (!firstReturn || t.back < firstReturn)) firstReturn = t.back;
  }
  for (const trip of shipments) {
    if (trip.originId !== planetId) continue;
    transportCargo += total(trip.cargo as Ore);
    if (!firstReturn || trip.returnsAt < firstReturn) firstReturn = trip.returnsAt;
  }
  const flights = trades.filter((t) => t.phase !== "OPEN");
  const entries = [
    ...shipments.map((trip) => ({
      kind: "shipment" as const,
      trip: { ...trip, overflow: forecast.warning(trip.id) },
      due: trip.dueAt,
    })),
    ...trades.map((trade) => ({
      kind: "market" as const,
      trade,
      due: trade.phase === "TRANSIT" ? trade.arrivesAt : trade.back,
    })),
  ].sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity));
  return {
    shipments: shipments.length,
    marketTrips: flights.length,
    trading: {
      now,
      level,
      limit,
      marketCargo,
      free: limit - marketCargo - transportCargo,
      firstReturn,
      total: entries.length,
      entries: entries.slice(0, 8),
    },
  };
}
