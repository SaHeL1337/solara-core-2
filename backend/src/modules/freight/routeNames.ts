import type { Tx } from "../empire/holdings";
import { prisma } from "../../lib/prisma";
import type { Freight, MarketOffer } from "../../generated/prisma";

type Shipment = Pick<Freight, "originId" | "destinationId" | "origin" | "destination">;
type Trade = Pick<MarketOffer, "sourceId" | "targetId" | "sourceName" | "targetName">;

// Refresh only the already-authorized active rows. In particular, do not resolve
// history, infer identity from coordinates, or overwrite a vanished port's last name.
export async function activeRouteNames(shipments: Shipment[], trades: Trade[], tx: Tx = prisma) {
  const ids = new Set<string>();
  for (const trip of shipments) {
    ids.add(trip.originId);
    ids.add(trip.destinationId);
  }
  for (const trade of trades) {
    ids.add(trade.sourceId);
    if (trade.targetId) ids.add(trade.targetId);
  }
  if (!ids.size) return;
  const ports = await tx.spaceObject.findMany({
    where: { id: { in: [...ids] }, type: "PLANET" },
    select: { id: true, name: true },
  });
  const names = new Map(ports.map(({ id, name }) => [id, name]));
  for (const trip of shipments) {
    trip.origin = names.get(trip.originId) ?? trip.origin;
    trip.destination = names.get(trip.destinationId) ?? trip.destination;
  }
  for (const trade of trades) {
    trade.sourceName = names.get(trade.sourceId) ?? trade.sourceName;
    if (trade.targetId) trade.targetName = names.get(trade.targetId) ?? trade.targetName;
  }
}
