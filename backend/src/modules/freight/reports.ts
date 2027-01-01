import { reportFlags } from "../messages/activity";
import type { Freight } from "../../generated/prisma";
import type { Tx } from "../empire/holdings";
import { total, type Ore } from "../mining/rules";

type Amounts = Partial<Ore & { flux: number }>;
export type ShippingReport = {
  userId: string;
  originId: string;
  destinationId?: string;
  title: string;
  type:
    | `TRADE_${"ACCEPTED" | "DELIVERED" | "FAILED" | "CANCELLED"}`
    | `FREIGHT_${"DELIVERED" | "DIVERTED" | "RETURNED" | "LOST"}`;
  message: string;
  acceptedByYou?: boolean;
  partner?: { key: string; name: string };
  arrivesAt?: Date | null;
  returnsAt?: Date | null;
  sent?: Amounts;
  expected?: Amounts;
  received?: Amounts;
  returning?: Amounts;
  lost?: Amounts;
  refunded?: Amounts;
  released?: Amounts;
};

// Snapshot both ends before ownership changes, with one lookup per batch.
// A return can outlive a deleted destination. Never guess its coordinates.
export async function publish(tx: Tx, reports: ShippingReport[]) {
  if (!reports.length) return;
  const ids = new Set(
    reports.flatMap((r) => (r.destinationId ? [r.originId, r.destinationId] : [r.originId])),
  );
  const locations = await tx.spaceObject.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, name: true, x: true, y: true },
  });
  const ports = new Map(locations.map((p) => [p.id, p]));
  await tx.message.createMany({
    data: reports.map(({ userId, title, originId, destinationId, acceptedByYou, ...body }) => ({
      recipientId: userId,
      senderId: "0",
      category: "REPORT",
      ...reportFlags(
        [body.type.startsWith("TRADE_") ? "trade" : "freight"],
        (body.type === "TRADE_DELIVERED" && !body.lost) ||
          (body.type === "TRADE_ACCEPTED" && acceptedByYou === true) ||
          body.type === "FREIGHT_DELIVERED" ||
          (body.type === "FREIGHT_RETURNED" && !body.lost),
      ),
      title,
      body: JSON.stringify({
        ...body,
        origin: ports.get(originId),
        target: destinationId ? ports.get(destinationId) : undefined,
      }),
    })),
  });
}

// Keep routine automatic transfers and empty return legs in the activity log.
export function freightReport(f: Freight, remaining: Ore, returned?: Ore): ShippingReport[] {
  const { userId, originId, destinationId, returnsAt } = f;
  const route = { userId, originId, destinationId };
  if (f.phase === "LOST") {
    if (!total(remaining)) return [];
    return [
      {
        ...route,
        type: "FREIGHT_LOST",
        title: "Freight lost",
        message: "The convoy lost its home port. All cargo still aboard was lost.",
        lost: remaining,
      },
    ];
  }
  if (returned) {
    if (!total(remaining)) return [];
    const lost = {
      titanium: remaining.titanium - returned.titanium,
      silicate: remaining.silicate - returned.silicate,
      isotope: remaining.isotope - returned.isotope,
    };
    return [
      {
        ...route,
        type: "FREIGHT_RETURNED",
        title: total(lost) ? "Freight overflow" : "Freight returned",
        message: total(lost)
          ? "The convoy returned, but storage at the origin was too full for all the cargo."
          : "The convoy brought its cargo back to the origin.",
        received: total(returned) ? returned : undefined,
        lost: total(lost) ? lost : undefined,
      },
    ];
  }
  const delivered = f.delivered as Ore | null;
  if (total(remaining)) {
    return [
      {
        ...route,
        type: "FREIGHT_DIVERTED",
        title: "Freight turning back",
        message:
          f.reason === "Destination lost"
            ? "The destination changed hands. The shipment is returning to its origin."
            : "Storage at the destination filled up. The excess is on its way back.",
        received: delivered && total(delivered) ? delivered : undefined,
        returning: remaining,
        returnsAt,
      },
    ];
  }
  return f.automatic
    ? []
    : [
        {
          ...route,
          type: "FREIGHT_DELIVERED",
          title: "Freight delivered",
          message:
            "The shipment was unloaded in full. Cargo space frees up when the convoy returns.",
          received: f.cargo as Ore,
          returnsAt,
        },
      ];
}
