import { randomUUID } from "node:crypto";
import type { MarketOffer } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import type { Tx } from "../empire/holdings";
import { empty, type Ore } from "../mining/rules";
import { ResourceService } from "../resources/resourc.service";
import { storageLimit } from "../resources/storage";
import { isGood } from "./rules";
import { reportTrade, reportWithdrawals } from "./reports";

// The same global row order is used by accept, settlement and internal freight.
export async function lockPorts(tx: Tx, ids: string[]) {
  return tx.$queryRaw<
    { id: string; ownerId: string }[]
  >`SELECT p.id,p."ownerId" FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id WHERE p.id=ANY(${ids}::text[]) ORDER BY p.id FOR UPDATE OF p,s`;
}

// Only call while the planet and stock rows are locked. Settle production
// under the old cap before releasing promised room.
export async function room(tx: Tx, id: string, changes: [string, number][]) {
  const { marketRoom } = await tx.planet.findUniqueOrThrow({
    where: { id },
    select: { marketRoom: true },
  });
  const held = { ...empty(), ...(marketRoom as Partial<Ore>) };
  for (const [k, n] of changes) {
    if (!isGood(k)) throw new Error("Invalid market material.");
    if (k === "flux") continue;
    held[k] += n;
    if (held[k] < 0) throw new Error("Missing market reservation.");
  }
  await tx.planet.update({ where: { id }, data: { marketRoom: held } });
}

export async function credit(tx: Tx, userId: string, id: string, key: string, amount: number) {
  if (!isGood(key)) throw new Error("Invalid market material.");
  if (key === "flux")
    await tx.user.update({ where: { id: userId }, data: { flux: { increment: amount } } });
  else await tx.spaceObject.update({ where: { id }, data: { [key]: { increment: amount } } });
}

export async function withdraw(tx: Tx, offer: MarketOffer, reason: string) {
  const { count } = await tx.marketOffer.updateMany({
    where: { id: offer.id, phase: "OPEN" },
    data: { phase: "CANCELLED", reason },
  });
  if (!count) throw new Error("Offer already closed.");
  await ResourceService.sync(offer.sourceId, tx);
  await room(tx, offer.sourceId, [[offer.give, -offer.giveAmount]]);
  await credit(tx, offer.makerId, offer.sourceId, offer.give, offer.giveAmount);
}

// Before calculating loot, put listed stock back in the warehouse. A listing
// cannot be used to protect resources during a raid.
export async function interruptOffers(tx: Tx, id: string, reason: string, raid = false) {
  await lockPorts(tx, [id]);
  const open = await tx.marketOffer.findMany({
    where: { sourceId: id, phase: "OPEN", ...(raid ? { give: { not: "flux" } } : {}) },
  });
  for (const offer of open) await withdraw(tx, offer, reason);
  await reportWithdrawals(tx, open, reason);
}

function parties(f: MarketOffer) {
  return [
    {
      user: f.makerId,
      id: f.sourceId,
      name: f.sourceName,
      send: f.give,
      amount: f.giveAmount,
      receive: f.want,
      qty: f.wantAmount,
      back: f.sourceReturn,
    },
    {
      user: f.takerId!,
      id: f.targetId!,
      name: f.targetName!,
      send: f.want,
      amount: f.wantAmount,
      receive: f.give,
      qty: f.giveAmount,
      back: f.targetReturn,
    },
  ];
}

async function resolve(tx: Tx, f: MarketOffer, lost: Set<string>, now: Date) {
  const failed = lost.size > 0;
  const { count } = await tx.marketOffer.updateMany({
    where: { id: f.id, phase: "TRANSIT" },
    data: failed
      ? {
          phase: "FAILED",
          reason: "Planet lost before delivery",
          sourceReturn: null,
          targetReturn: null,
        }
      : { phase: "DELIVERED" },
  });
  if (!count) return;
  const turnarounds = new Map<string, Date>();
  const losses = { makerOverflow: 0, takerOverflow: 0 };
  for (const a of parties(f)) {
    if (!failed) {
      if (!isGood(a.receive)) throw Error("Invalid delivery");
      let accepted = a.qty;
      if (a.receive !== "flux") {
        // Both ports are locked. Unload against actual stock at arrival, even
        // during worker catch-up. Each side bears only its own overflow.
        const planet = await ResourceService.sync(a.id, tx, f.arrivesAt!);
        const roomLeft = storageLimit(planet, a.receive) - planet.spaceObject[a.receive];
        accepted = Math.min(a.qty, Math.max(0, Math.floor(roomLeft)));
        losses[a.user === f.makerId ? "makerOverflow" : "takerOverflow"] = a.qty - accepted;
      }
      if (accepted) await credit(tx, a.user, a.id, a.receive, accepted);
    } else if (a.send === "flux") {
      await credit(tx, a.user, a.id, "flux", a.amount);
    } else if (!lost.has(a.id)) {
      // The surviving convoy turns around. Ordinary freight handles the
      // return capacity, home overflow and any subsequent loss of its origin.
      const duration = Math.max(0, Math.min(+now - +f.acceptedAt!, +a.back! - +f.arrivesAt!));
      const back = new Date(+now + duration);
      turnarounds.set(a.user, back);
      await tx.freight.create({
        data: {
          userId: a.user,
          requestId: randomUUID(),
          originId: a.id,
          origin: a.name,
          destinationId: a.id === f.sourceId ? f.targetId! : f.sourceId,
          destination: a.id === f.sourceId ? f.targetName! : f.sourceName,
          cargo: { ...empty(), [a.send]: a.amount },
          phase: "RETURNING",
          reason: "Market trade cancelled",
          launchedAt: f.acceptedAt!,
          arrivesAt: f.arrivesAt!,
          returnsAt: back,
          dueAt: back,
        },
      });
    }
  }
  if (losses.makerOverflow || losses.takerOverflow)
    await tx.marketOffer.update({ where: { id: f.id }, data: losses });
  await reportTrade(
    tx,
    { ...f, ...losses },
    failed ? "TRADE_FAILED" : "TRADE_DELIVERED",
    turnarounds,
  );
}

export async function loseMarket(tx: Tx, ids: string[], now: Date) {
  if (!ids.length) return;
  await lockPorts(tx, ids);
  const affected = { OR: [{ sourceId: { in: ids } }, { targetId: { in: ids } }] };
  const flights = await tx.marketOffer.findMany({ where: { ...affected, phase: "TRANSIT" } });
  await lockPorts(tx, [...ids, ...flights.flatMap((f) => [f.sourceId, f.targetId!])]);
  const open = await tx.marketOffer.findMany({ where: { sourceId: { in: ids }, phase: "OPEN" } });
  for (const f of open) await withdraw(tx, f, "Planet lost");
  await reportWithdrawals(tx, open, "Planet lost");
  // An arrival that predates the capture stands even during worker catch-up.
  for (const f of flights)
    await resolve(tx, f, f.arrivesAt! <= now ? new Set() : new Set(ids), now);
  await tx.marketOffer.updateMany({
    where: { sourceId: { in: ids }, sourceReturn: { gt: now } },
    data: { sourceReturn: null },
  });
  await tx.marketOffer.updateMany({
    where: { targetId: { in: ids }, targetReturn: { gt: now } },
    data: { targetReturn: null },
  });
}

export async function settleMarket(now = new Date()) {
  const due = await prisma.marketOffer.findMany({
    where: { phase: "TRANSIT", arrivesAt: { lte: now } },
    take: 100,
    orderBy: [{ arrivesAt: "asc" }, { id: "asc" }],
  });
  for (const f of due) {
    await prisma.$transaction(async (tx) => {
      const locked = await lockPorts(tx, [f.sourceId, f.targetId!]);
      const lost = new Set(
        parties(f)
          .filter((a) => !locked.some((p) => p.id === a.id && p.ownerId === a.user))
          .map((a) => a.id),
      );
      await resolve(tx, f, lost, now);
    });
  }
}
