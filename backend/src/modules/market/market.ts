import { randomUUID } from "node:crypto";
import { command, type CommandTx } from "../../lib/command";
import { activeOffers, receipt } from "./receipts";
import { reportTrade } from "./reports";
import type { MarketOffer } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { holdings, lockHoldings, saveStocks, type Tx } from "../empire/holdings";
import { incomingCargo, maximumRange, ore, prepare, travel, type Port } from "../freight/freight";
import { materials, type Ore } from "../mining/rules";
import { projectedStock, storageLimit } from "../resources/storage";
import { planetProduction, productionOwner } from "../resources/production";
import { accountForMarket } from "./bookings";
import { lockPorts, room, withdraw } from "./settlement";
import {
  isGood,
  maxDeliverySeconds,
  maxAmount,
  maxOffers,
  portions,
  type Purchase,
  validateTerms,
  weights,
  type Terms,
} from "./rules";

function identifier(value: string) {
  if (typeof value !== "string" || !value || value.length > 100)
    throw new Error("Choose a valid planet and offer.");
  return value;
}

async function port(tx: Tx, userId: string, id: string, now: Date) {
  const { rows } = await holdings(userId, tx, [id], now);
  if (!rows.length) throw new Error("Planet no longer available.");
  const trips = await tx.freight.findMany({
    where: { userId, dueAt: { not: null }, OR: [{ originId: id }, { destinationId: id }] },
  });
  const [b] = await accountForMarket(tx, prepare(rows, [], trips), now);
  return b;
}

const available = (b: Port, k: keyof Ore) =>
  Math.max(0, storageLimit(b.p, k) - b.p[k] - b.inbound[k]);

// Project each supplying planet once per board, even with multiple listings.
// Only the resulting valid quotes leave the server.
async function sellerSpace(ids: string[], now: Date) {
  const space = new Map<string, Ore>();
  if (!ids.length) return space;
  const [planets, trips] = await Promise.all([
    prisma.planet.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        ownerId: true,
        storageCapacity: true,
        marketRoom: true,
        buildings: { select: { type: true, level: true } },
        owner: productionOwner,
        spaceObject: { select: { titanium: true, silicate: true, isotope: true, updatedAt: true } },
      },
    }),
    prisma.freight.findMany({
      where: {
        dueAt: { not: null },
        OR: [{ originId: { in: ids } }, { destinationId: { in: ids } }],
      },
      select: {
        originId: true,
        destinationId: true,
        phase: true,
        cargo: true,
        delivered: true,
        userId: true,
      },
    }),
  ]);
  const owners = new Map(planets.map((p) => [p.id, p.ownerId]));
  for (const p of planets) {
    const s = p.spaceObject;
    const { production } = planetProduction(p.buildings, p.owner);
    const stock = projectedStock(p, s, production, (+now - +s.updatedAt) / 1000);
    space.set(
      p.id,
      ore((k) => storageLimit(p, k) - Math.floor(stock[k])),
    );
  }
  for (const trip of trips) {
    const { id, cargo } = incomingCargo(trip);
    const free = space.get(id);
    if (free && trip.userId === owners.get(id)) for (const k of materials) free[k] -= cargo[k];
  }
  return space;
}

function check(b: Port, send: string, amount: number, receive: string, qty: number, flux: number) {
  if (!b.level) return "Trading Hub required";
  if (b.p.siege) return "Planet under siege";
  if (!isGood(send) || !isGood(receive)) return "Invalid offer";
  if (send === "flux") {
    if (flux < amount) return "Not enough Flux";
  } else {
    if (b.free < amount) return "Not enough free cargo";
    if (b.p[send] < amount) return "Not enough " + send;
  }
  if (receive !== "flux" && available(b, receive) < qty) return "Not enough room for " + receive;
  return null;
}

async function spend(
  tx: Tx,
  b: Port,
  userId: string,
  send: string,
  amount: number,
  receive: string,
  qty: number,
  now: Date,
  listing: boolean,
) {
  const { flux, displayName } = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { flux: true, displayName: true },
  });
  const error = check(b, send, amount, receive, listing ? 0 : qty, flux);
  if (error) throw new Error(error);
  if (!isGood(send)) throw new Error("Invalid material.");
  if (send === "flux") {
    const charged = await tx.user.updateMany({
      where: { id: userId, flux: { gte: amount } },
      data: { flux: { decrement: amount } },
    });
    if (!charged.count) throw new Error("Not enough Flux.");
  } else b.p[send] -= amount;
  await saveStocks(tx, [b.p], now);
  await room(tx, b.p.id, [listing ? [send, amount] : [receive, qty]]);
  return displayName || "Commander";
}

export async function postOffer(
  userId: string,
  input: Terms & { planetId: string; requestId: string },
  npc = false,
  outer?: CommandTx,
) {
  const sourceId = identifier(input.planetId),
    requestId = identifier(input.requestId);
  const { give, want, giveAmount, wantAmount, maxSeconds } = input;
  const terms = { give, want, giveAmount, wantAmount, maxSeconds };
  validateTerms(terms);
  return command(outer, async (tx) => {
    await lockHoldings(tx, userId, [sourceId]);
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
    const old = await tx.marketOffer.findUnique({
      where: { makerId_requestId: { makerId: userId, requestId } },
    });
    if (old) {
      if (
        old.sourceId !== sourceId ||
        old.listingId ||
        old.give !== give ||
        old.want !== want ||
        (old.initialGive ?? old.giveAmount) !== giveAmount ||
        (old.initialWant ?? old.wantAmount) !== wantAmount ||
        old.maxSeconds !== maxSeconds
      )
        throw new Error("Order already used.");
      return { id: old.id };
    }
    const now = new Date();
    const open = { makerId: userId, phase: "OPEN" };
    if ((await tx.marketOffer.count({ where: open })) >= maxOffers)
      throw new Error("Withdraw an offer first. Limit of " + maxOffers + " open offers.");
    if (
      (await tx.marketOffer.count({
        where: { makerId: userId, listingId: null, createdAt: { gt: new Date(+now - 60000) } },
      })) >= 30
    )
      throw new Error("Try again in a minute.");
    if (
      npc &&
      (!(await tx.user.findUnique({ where: { id: userId }, select: { isNpc: true } }))?.isNpc ||
        (await tx.marketOffer.count({ where: { ...open, sourceId } })))
    )
      throw new Error("NPC listing unavailable.");
    const b = await port(tx, userId, sourceId, now);
    const makerName = await spend(tx, b, userId, give, giveAmount, want, wantAmount, now, true);
    return tx.marketOffer.create({
      data: { ...terms, makerId: userId, makerName, sourceId, sourceName: b.p.name, requestId },
      select: { id: true },
    });
  });
}

export async function cancelOffer(userId: string, id: string, outer?: CommandTx) {
  identifier(id);
  return command(outer, async (tx) => {
    const f = await tx.marketOffer.findFirst({ where: { id, makerId: userId, phase: "OPEN" } });
    if (!f) throw new Error("Offer already closed.");
    await lockHoldings(tx, userId, [f.sourceId]);
    const current = await tx.marketOffer.findFirst({ where: { id, phase: "OPEN" } });
    if (!current) throw new Error("Offer already closed.");
    await withdraw(tx, current, "Withdrawn");
    return { id };
  });
}

type Point = { x: number; y: number; fastFreight: boolean };
function timing(give: string, want: string, a: Point, b: Point) {
  const outbound = give === "flux" ? 0 : travel(a, b);
  const inbound = want === "flux" ? 0 : travel(b, a);
  return { outbound, inbound, seconds: Math.max(outbound, inbound) };
}

export async function acceptOffer(
  userId: string,
  input: { planetId: string; id: string; seconds: number; purchase?: Purchase },
  outer?: CommandTx,
) {
  const targetId = identifier(input.planetId),
    id = identifier(input.id);
  return command(outer, async (tx) => {
    const listing = await tx.marketOffer.findUnique({
      where: { id },
      select: { sourceId: true, makerId: true },
    });
    if (!listing) throw new Error("This offer has already closed.");
    if (listing.makerId === userId) throw new Error("You cannot accept your own offer.");
    const locked = await lockPorts(tx, [listing.sourceId, targetId]);
    // Re-read after the port lock. A prior buyer can change the quantity
    // without closing the offer. Never silently substitute a smaller order.
    const f = await tx.marketOffer.findUnique({ where: { id } });
    if (!f || f.phase !== "OPEN") throw new Error("This offer has already closed.");
    const q = input.purchase;
    const selected =
      q === undefined && f.initialGive === null
        ? { receive: f.giveAmount, pay: f.wantAmount }
        : portions(f).find(
            (part) =>
              part.remaining === q?.remaining && part.receive === q.receive && part.pay === q.pay,
          );
    if (!selected) throw new Error("Offer changed or invalid amount. Review the remaining goods.");
    const { receive, pay } = selected;
    const partial = receive < f.giveAmount;
    if (
      !locked.some((p) => p.id === targetId && p.ownerId === userId) ||
      !locked.some((p) => p.id === f.sourceId && p.ownerId === f.makerId)
    )
      throw new Error("Planet ownership changed.");
    const now = new Date();
    const seller = await port(tx, f.makerId, f.sourceId, now);
    const source = seller.p;
    if (source.siege || !source.buildings.TRADING_HUB)
      throw new Error("The supplying port is closed.");
    if (!isGood(f.want)) throw new Error("Invalid offer");
    if (f.want !== "flux" && pay > available(seller, f.want))
      throw new Error("Seller storage changed. Refresh offers to see what fits.");
    const b = await port(tx, userId, targetId, now);
    const { outbound, inbound, seconds } = timing(f.give, f.want, source, b.p);
    if (seconds > f.maxSeconds || seconds !== input.seconds)
      throw new Error("Delivery time changed or out of range. Refresh offers.");
    const arrivesAt = new Date(+now + seconds * 1000);
    const ta = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { displayName: true },
    });
    const flight = {
      phase: "TRANSIT",
      takerId: userId,
      takerName: ta.displayName || "Commander",
      targetId,
      targetName: b.p.name,
      acceptedAt: now,
      arrivesAt,
      sourceReturn: outbound ? new Date(+arrivesAt + outbound * 1000) : null,
      targetReturn: inbound ? new Date(+arrivesAt + inbound * 1000) : null,
    };
    const [root] = await tx.marketOffer.updateManyAndReturn({
      where: { id, phase: "OPEN", giveAmount: f.giveAmount, wantAmount: f.wantAmount },
      data: partial
        ? {
            initialGive: f.initialGive ?? f.giveAmount,
            initialWant: f.initialWant ?? f.wantAmount,
            giveAmount: f.giveAmount - receive,
            wantAmount: f.wantAmount - pay,
          }
        : flight,
    });
    if (!root) throw new Error("This offer changed. Refresh offers.");
    // The remainder stays under the same listing ID. Each convoy settles
    // independently, including its own cargo release and loss on capture.
    const taken = partial
      ? await tx.marketOffer.create({
          data: {
            listingId: id,
            requestId: randomUUID(),
            makerId: f.makerId,
            makerName: f.makerName,
            sourceName: f.sourceName,
            sourceId: f.sourceId,
            maxSeconds: f.maxSeconds,
            give: f.give,
            want: f.want,
            giveAmount: receive,
            wantAmount: pay,
            ...flight,
          },
        })
      : root;
    await spend(tx, b, userId, f.want, pay, f.give, receive, now, false);
    // Only the filled part leaves storage and earns a delivery reservation.
    await saveStocks(tx, [source], now);
    await room(tx, source.id, [
      [f.give, -receive],
      [f.want, pay],
    ]);
    await reportTrade(tx, taken, "TRADE_ACCEPTED", undefined, f.giveAmount - receive);
    return { id: taken.id, arrivesAt };
  });
}

type PublicOffer = Pick<
  MarketOffer,
  | "id"
  | "sourceId"
  | "makerName"
  | "give"
  | "want"
  | "giveAmount"
  | "wantAmount"
  | "maxSeconds"
  | "initialGive"
  | "initialWant"
> &
  Point;
export async function marketState(userId: string, planetId: string) {
  identifier(planetId);
  const now = new Date();
  const b = await port(prisma, userId, planetId, now),
    p = b.p;
  const radius = maximumRange(maxDeliverySeconds);
  const sides = [
    { makerId: userId, sourceId: planetId },
    { takerId: userId, targetId: planetId },
  ];
  const [user, open, active, recent] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { flux: true } }),
    prisma.$queryRaw<PublicOffer[]>`
      SELECT m.id,m."sourceId",m."makerName",m.give,m.want,m."giveAmount",m."wantAmount",m."maxSeconds",m."initialGive",m."initialWant",s.x,s.y,
        EXISTS(SELECT 1 FROM "ResearchedNode" n WHERE n."userId"=m."makerId" AND n."nodeId"='FAST_FREIGHT') AS "fastFreight"
      FROM "MarketOffer" m JOIN "SpaceObject" s ON s.id=m."sourceId"
      JOIN "Planet" a ON a.id=s.id AND a."ownerId"=m."makerId"
      WHERE m.phase='OPEN' AND m."makerId"<>${userId}
        AND s.x BETWEEN ${p.x - radius} AND ${p.x + radius} AND s.y BETWEEN ${p.y - radius} AND ${p.y + radius}
        AND NOT EXISTS (SELECT 1 FROM "Conquest" c WHERE c."spaceObjectId"=a.id AND c."isActive")
      ORDER BY (s.x::float-${p.x})^2+(s.y::float-${p.y})^2,m.id`,
    activeOffers(userId, planetId, now),
    prisma.marketOffer.findMany({
      where: { OR: sides, phase: { in: ["DELIVERED", "FAILED", "CANCELLED"] } },
      orderBy: [{ acceptedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 10,
    }),
  ]);
  const local = open
    .map((f) => ({ ...f, ...timing(f.give, f.want, f, p) }))
    .filter((f) => f.seconds <= f.maxSeconds);
  const space = await sellerSpace(
    [...new Set(local.filter((f) => f.want !== "flux").map((f) => f.sourceId))],
    now,
  );
  const offers = local.flatMap(
    ({ x, y, fastFreight, sourceId, outbound, inbound, seconds, ...f }) => {
      if (!isGood(f.want)) return [];
      const limit = f.want === "flux" ? Infinity : (space.get(sourceId)?.[f.want] ?? 0);
      const sellable = portions(f).filter((q) => q.pay <= limit);
      if (!sellable.length) return [];
      const quotes = sellable.filter((q) => !check(b, f.want, q.pay, f.give, q.receive, user.flux));
      return [
        {
          ...f,
          seconds,
          returnSeconds: inbound ? seconds + inbound : null,
          quotes,
          blocked: quotes.length
            ? null
            : check(b, f.want, sellable[0].pay, f.give, sellable[0].receive, user.flux),
        },
      ];
    },
  );
  const mine = [...active, ...recent.filter((f) => !active.some((a) => a.id === f.id))].map((f) => {
    const row = receipt(f, userId);
    if (f.phase !== "OPEN" || !isGood(f.want) || f.want === "flux") return row;
    const limit = available(b, f.want);
    return { ...row, paused: !portions(f).some((q) => q.pay <= limit) };
  });
  return {
    now,
    planetId,
    level: b.level,
    limit: b.limit,
    free: b.free,
    marketCargo: b.marketCargo,
    firstReturn: b.firstReturn,
    fastFreight: p.fastFreight,
    siege: p.siege,
    stock: { ...ore((k) => p[k]), flux: user.flux },
    space: ore((k) => available(b, k)),
    weights,
    maxAmount,
    offers,
    mine,
  };
}
