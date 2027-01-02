import type { MarketOffer } from "../../generated/prisma";
import type { Tx } from "../empire/holdings";
import { publish, type ShippingReport } from "../freight/reports";
import { empty, total, type Ore } from "../mining/rules";
import { profileKey } from "../users/names";
import { receipt } from "./receipts";
import { isGood } from "./rules";

export async function reportTrade(
  tx: Tx,
  f: MarketOffer,
  type: "TRADE_ACCEPTED" | "TRADE_DELIVERED" | "TRADE_FAILED",
  turnarounds = new Map<string, Date>(),
  remaining = 0,
) {
  // Use current public names. Old offers can predate a rename or account deletion.
  const traders = await tx.user.findMany({
    where: { id: { in: [f.makerId, f.takerId!] } },
    select: { id: true, displayName: true },
  });
  const reports = traders.map(({ id: userId }): ShippingReport => {
    const maker = f.makerId === userId;
    const other = traders.find((p) => p.id !== userId);
    const route = {
      type,
      userId,
      partner: other && { key: profileKey(other.id), name: other.displayName || "Commander" },
      originId: maker ? f.sourceId : f.targetId!,
      destinationId: maker ? f.targetId! : f.sourceId,
    };
    const r = receipt(f, userId);
    const sent = { [r.send]: r.sendAmount };
    const purchase = { [r.receive]: r.receiveAmount };
    if (type === "TRADE_ACCEPTED")
      return {
        ...route,
        title: maker && remaining ? "Trade partially accepted" : "Trade accepted",
        acceptedByYou: !maker,
        message: maker
          ? remaining
            ? `Part of your offer sold. ${remaining.toLocaleString("de-DE")} ${f.give} remains on the market.`
            : "Your offer was accepted. Delivery is underway."
          : "You accepted this offer. Delivery is underway.",
        sent,
        expected: purchase,
        arrivesAt: f.arrivesAt,
        returnsAt: r.back,
      };
    if (type === "TRADE_DELIVERED")
      return {
        ...route,
        title: r.lostAmount ? "Trade overflow" : "Trade delivered",
        message: r.lostAmount
          ? "Storage was full on arrival. Excess cargo was lost."
          : "Your delivery arrived in full.",
        sent,
        received:
          r.receiveAmount > r.lostAmount
            ? { [r.receive]: r.receiveAmount - r.lostAmount }
            : undefined,
        lost: r.lostAmount ? { [r.receive]: r.lostAmount } : undefined,
        returnsAt: r.back,
      };
    const returnsAt = turnarounds.get(userId);
    const failed = { ...route, title: "Trade interrupted" };
    if (r.send === "flux")
      return {
        ...failed,
        message: "A planet was lost before delivery. Your Flux was refunded.",
        refunded: sent,
      };
    return returnsAt
      ? {
          ...failed,
          message: "The other port changed hands. Your cargo is returning home.",
          returning: sent,
          returnsAt,
        }
      : {
          ...failed,
          message: "You lost the sending planet before delivery and the cargo was lost.",
          lost: sent,
        };
  });
  await publish(tx, reports);
}

// One alert per port even if a single raid closes many listings.
export async function reportWithdrawals(tx: Tx, offers: MarketOffer[], reason: string) {
  const byPort = new Map<string, { userId: string; count: number; goods: Ore; flux: number }>();
  for (const { sourceId, makerId, give, giveAmount } of offers) {
    if (!isGood(give)) continue;
    const port = byPort.get(sourceId) ?? { userId: makerId, count: 0, goods: empty(), flux: 0 };
    port.count++;
    if (give === "flux") port.flux += giveAmount;
    else port.goods[give] += giveAmount;
    byPort.set(sourceId, port);
  }
  const message =
    reason === "Planet lost"
      ? "The port changed hands. Open offers were cancelled before the transfer."
      : reason === "Siege began"
        ? "The port closed when the siege began. Open offers were cancelled."
        : reason === "Wormhole raid"
          ? "Listed resources were released before the wormhole raid and could be looted."
          : "Listed resources were released before the raid and could be looted.";
  await publish(
    tx,
    [...byPort].map(([originId, { userId, count, goods, flux }]) => ({
      userId,
      originId,
      type: "TRADE_CANCELLED",
      title: count === 1 ? "Market offer closed" : count + " market offers closed",
      message,
      released: total(goods) ? goods : undefined,
      refunded: flux ? { flux } : undefined,
    })),
  );
}
