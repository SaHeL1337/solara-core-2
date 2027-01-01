import type { MarketOffer } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";

// Each side releases its cargo independently. A Flux payment has no return leg.
export function activeOffers(userId: string, planetId: string, now: Date) {
  return prisma.marketOffer.findMany({
    where: {
      OR: [
        {
          makerId: userId,
          sourceId: planetId,
          OR: [{ phase: { in: ["OPEN", "TRANSIT"] } }, { sourceReturn: { gt: now } }],
        },
        {
          takerId: userId,
          targetId: planetId,
          OR: [{ phase: "TRANSIT" }, { targetReturn: { gt: now } }],
        },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
}

export function receipt(f: MarketOffer, userId: string) {
  const maker = f.makerId === userId;
  return {
    id: f.id,
    phase: f.phase,
    reason: f.reason,
    partner: maker ? f.takerName : f.makerName,
    other: maker ? f.targetName : f.sourceName,
    send: maker ? f.give : f.want,
    listedAmount: maker && f.phase === "OPEN" ? f.initialGive : null,
    sendAmount: maker ? f.giveAmount : f.wantAmount,
    receive: maker ? f.want : f.give,
    lostAmount: maker ? f.makerOverflow : f.takerOverflow,
    receiveAmount: maker ? f.wantAmount : f.giveAmount,
    maxSeconds: f.maxSeconds,
    acceptedAt: f.acceptedAt,
    arrivesAt: f.arrivesAt,
    back: maker ? f.sourceReturn : f.targetReturn,
  };
}
