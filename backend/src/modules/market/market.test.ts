import { beforeEach, expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { resetPlayer } from "../admin/reset";
import { deleteUser } from "../admin/admin.service";
import { getMessages } from "../messages/messages.service";
import { getUserState, playerState } from "../users/users.service";
import { profileKey } from "../users/names";
import { exchangeFlux } from "../trading/trading.service";
import { balance, balanceDue } from "../freight/balance";
import { send, settleFreight, freightState, losePort } from "../freight/freight";
import { maintainNpcOffers } from "../npcs/market";
import { acceptOffer, cancelOffer, marketState, postOffer } from "./market";
import { interruptOffers, settleMarket } from "./settlement";
import { current, materialize } from "../../config/balance";
import { fleetService } from "../fleet/fleet.service";
import { upgradeMarketRoom } from "../../scripts/upgrade-market-room";
import { portions, validateTerms, type Terms } from "./rules";

const a = "test-user-buildings",
  b = "other",
  c = "third";
const terms: Terms = {
  give: "titanium",
  giveAmount: 1000,
  want: "silicate",
  wantAmount: 900,
  maxSeconds: 1830,
};
const listing = { ...terms, planetId: "aa", requestId: "one" };
const buy = (id: string) => ({ id, planetId: "bb", seconds: 1830 });
const stock = (id: string) => prisma.spaceObject.findUniqueOrThrow({ where: { id } });
const flux = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).flux;
const reports = async (recipientId: string) =>
  (await prisma.message.findMany({ where: { recipientId, tags: { has: "trade" } } })).map((m) =>
    JSON.parse(m.body),
  );

beforeEach(async () => {
  await prisma.user.createMany({ data: [a, b, c].map((id) => ({ id, displayName: id, flux: 3 })) });
  for (const [id, ownerId, x] of [
    ["aa", a, 0],
    ["bb", b, 120],
    ["cc", c, -120],
    ["home", a, 120],
  ] as const) {
    const n = id === "home" ? 0 : 5000;
    await prisma.spaceObject.create({
      data: {
        id,
        x,
        y: 0,
        name: id,
        type: "PLANET",
        titanium: n,
        silicate: n,
        isotope: n,
        planet: { create: { ownerId, buildings: { create: { type: "TRADING_HUB", level: 1 } } } },
      },
    });
  }
});

it("reports both sides of a trade exactly once with public profiles and mapped ports", async () => {
  const { id } = await postOffer(a, listing);
  await prisma.user.update({ where: { id: a }, data: { displayName: "Sunny" } });
  await expect(acceptOffer(b, { ...buy(id), seconds: 1 })).rejects.toThrow();
  expect(await prisma.message.count()).toBe(0);
  const { arrivesAt } = await acceptOffer(b, buy(id));
  await expect(acceptOffer(c, { ...buy(id), planetId: "cc" })).rejects.toThrow();
  expect(await reports(a)).toMatchObject([
    {
      type: "TRADE_ACCEPTED",
      message: "Your offer was accepted. Delivery is underway.",
      sent: { titanium: 1000 },
      expected: { silicate: 900 },
      origin: { name: "aa", x: 0, y: 0 },
      target: { name: "bb", x: 120, y: 0 },
      partner: { key: profileKey(b), name: b },
      arrivesAt: arrivesAt.toISOString(),
    },
  ]);
  const buyer = await reports(b);
  expect(buyer).toMatchObject([
    {
      type: "TRADE_ACCEPTED",
      sent: { silicate: 900 },
      expected: { titanium: 1000 },
      origin: { name: "bb", x: 120, y: 0 },
      target: { name: "aa", x: 0, y: 0 },
      partner: { key: profileKey(a), name: "Sunny" },
    },
  ]);
  expect(JSON.stringify(buyer)).not.toContain(a);
  await Promise.all([settleMarket(arrivesAt), settleMarket(arrivesAt)]);
  expect(await reports(a)).toHaveLength(2);
  expect(await reports(b)).toHaveLength(2);
  expect(await reports(a)).toContainEqual(
    expect.objectContaining({
      type: "TRADE_DELIVERED",
      received: { silicate: 900 },
    }),
  );
  expect(await reports(b)).toContainEqual(
    expect.objectContaining({
      type: "TRADE_DELIVERED",
      received: { titanium: 1000 },
    }),
  );
  expect(await reports(c)).toEqual([]);
  expect(await prisma.message.findMany({ where: { isRead: false } })).toMatchObject([
    { recipientId: a, title: "Trade accepted", tags: ["trade"] },
  ]);
  expect(await prisma.message.count({ where: { tags: { has: "activity" } } })).toBe(3);
});

it("groups forced closures per port and skips voluntary withdrawals", async () => {
  const { id } = await postOffer(a, listing);
  await cancelOffer(a, id);
  await postOffer(a, { ...listing, requestId: "again" });
  await postOffer(a, { ...listing, requestId: "another" });
  await prisma.$transaction((tx) => interruptOffers(tx, "aa", "Raided", true));
  expect(await reports(a)).toMatchObject([
    {
      type: "TRADE_CANCELLED",
      released: { titanium: 2000 },
      origin: { x: 0, y: 0 },
    },
  ]);
});

it("shows only local activity, charging the sender until its own return", async () => {
  const overview = async (id: string, planet: string) =>
    (await playerState(id, planet, ""))?.active?.trading;
  const { id } = await postOffer(a, listing);
  await send(a, {
    from: "aa",
    to: "home",
    requestId: "ship",
    cargo: { titanium: 0, silicate: 0, isotope: 500 },
  });
  const local = await overview(a, "aa");
  expect(local).toMatchObject({
    total: 2,
    free: 8500,
    marketCargo: 1000,
    entries: [
      { kind: "shipment", trip: { origin: "aa", destination: "home" } },
      { kind: "market", trade: { id, phase: "OPEN" }, due: null },
    ],
  });
  expect(await overview(a, "home")).toMatchObject({ total: 1, free: 10000, firstReturn: null });
  expect(await overview(b, "bb")).toMatchObject({ total: 0 });
  const { arrivesAt } = await acceptOffer(b, buy(id));
  const buyer = await overview(b, "bb");
  expect(buyer).toMatchObject({
    free: 9100,
    entries: [
      { due: arrivesAt, trade: { send: "silicate", receive: "titanium", phase: "TRANSIT" } },
    ],
  });
  expect(buyer?.entries[0]).not.toHaveProperty("trade.makerId");
  await settleMarket(arrivesAt);
  expect((await overview(a, "aa"))?.entries).toContainEqual(
    expect.objectContaining({
      trade: expect.objectContaining({ send: "titanium", phase: "DELIVERED" }),
      due: expect.any(Date),
    }),
  );
  await prisma.marketOffer.update({ where: { id }, data: { sourceReturn: new Date(0) } });
  expect(await overview(a, "aa")).toMatchObject({ total: 1, free: 9500, marketCargo: 0 });
  expect(await overview(b, "bb")).toMatchObject({ total: 1, free: 9100 });
});

it("uses the same hub cargo for open offers, barter flights and transport until return", async () => {
  const [{ id }, retry] = await Promise.all([postOffer(a, listing), postOffer(a, listing)]);
  expect(retry.id).toBe(id);
  expect((await stock("aa")).titanium).toBe(4000);
  expect((await freightState(a, "aa", "home")).origin).toMatchObject({
    free: 9000,
    marketCargo: 1000,
  });
  await expect(
    send(a, {
      from: "aa",
      to: "home",
      requestId: "over",
      cargo: { titanium: 3000, silicate: 3001, isotope: 3000 },
    }),
  ).rejects.toThrow("cargo");
  await expect(exchangeFlux(a, [{ planetId: "aa", fluxAmount: 5 }])).rejects.toThrow(
    "Insufficient",
  );
  const board = await marketState(b, "bb");
  expect(board.offers[0]).toMatchObject({ id, seconds: 1830, returnSeconds: 3660, blocked: null });
  expect(board.offers[0]).not.toHaveProperty("makerId");
  expect((await marketState(a, "home")).offers).toEqual([]);
  await expect(acceptOffer(a, { ...buy(id), planetId: "home" })).rejects.toThrow("own");
  await expect(acceptOffer(b, { ...buy(id), seconds: 30 })).rejects.toThrow("time");
  const { arrivesAt } = await acceptOffer(b, buy(id));
  await expect(cancelOffer(a, id)).rejects.toThrow();
  expect((await marketState(b, "bb")).free).toBe(9100);
  expect((await stock("bb")).silicate).toBe(4100);
  await settleMarket(new Date(+arrivesAt - 1));
  expect((await stock("bb")).titanium).toBe(5000);
  await Promise.all([settleMarket(arrivesAt), settleMarket(arrivesAt)]);
  expect(await stock("bb")).toMatchObject({ titanium: 6000, silicate: 4100 });
  expect(await stock("aa")).toMatchObject({ titanium: 4000, silicate: 5900 });
  expect((await marketState(b, "bb")).free).toBe(9100);
  expect(await flux(b)).toBe(3);
  await prisma.marketOffer.update({
    where: { id },
    data: { sourceReturn: new Date(0), targetReturn: new Date(0) },
  });
  expect((await marketState(b, "bb")).free).toBe(10000);
});

it("serializes the race to buy or withdraw a lot", async () => {
  const { id } = await postOffer(a, listing);
  const attempts = await Promise.allSettled([
    acceptOffer(c, { ...buy(id), planetId: "cc" }),
    acceptOffer(b, buy(id)),
    cancelOffer(a, id),
  ]);
  expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  await settleMarket(new Date(Date.now() + 3600000));
  const all = await prisma.spaceObject.aggregate({ _sum: { titanium: true, silicate: true } });
  expect(all._sum).toEqual({ titanium: 15000, silicate: 15000 });
});

it("lets mines fill the requested tank while listed goods stay stored and lootable", async () => {
  const { id } = await postOffer(a, listing);
  await prisma.planetBuilding.createMany({
    data: ["TITANIUM_MINE", "SILICATE_MINE"].map((type) => ({ planetId: "aa", type, level: 40 })),
  });
  await prisma.spaceObject.update({ where: { id: "aa" }, data: { updatedAt: new Date(0) } });
  expect((await getUserState(a, "aa"))?.planets[0]).toMatchObject({
    titanium: 9000,
    silicate: 10000,
  });
  await prisma.$transaction((tx) => interruptOffers(tx, "aa", "Raided", true));
  expect(await stock("aa")).toMatchObject({ titanium: 10000, silicate: 10000 });
  await expect(acceptOffer(b, buy(id))).rejects.toThrow();
  expect((await marketState(a, "aa")).free).toBe(10000);
});

it("lets either tank fill and reports only each recipient's actual overflow", async () => {
  await prisma.spaceObject.update({ where: { id: "aa" }, data: { silicate: 10000 } });
  await prisma.spaceObject.update({ where: { id: "bb" }, data: { titanium: 9750 } });
  const { id } = await postOffer(a, listing);
  const [offer] = (await marketState(b, "bb")).offers;
  expect(offer).toMatchObject({ roomAtArrival: 250, blocked: null });
  expect(offer).not.toHaveProperty("sourceId");
  expect(offer.quotes.slice(-1)[0].receive).toBe(1000);
  expect((await marketState(a, "aa")).mine[0]).toMatchObject({
    overflow: { amounts: { silicate: 900 } },
  });
  const { arrivesAt } = await acceptOffer(b, buy(id));
  expect((await marketState(a, "aa")).mine[0]).toMatchObject({
    overflow: { amounts: { silicate: 900 } },
  });
  expect((await marketState(b, "bb")).mine[0]).toMatchObject({
    overflow: { amounts: { titanium: 750 } },
  });
  expect((await playerState(b, "bb", ""))?.active?.trading?.entries[0]).toMatchObject({
    trade: { overflow: { planet: "bb", amounts: { titanium: 750 } } },
  });
  await Promise.all([settleMarket(arrivesAt), settleMarket(arrivesAt)]);
  expect(await stock("aa")).toMatchObject({ titanium: 4000, silicate: 10000 });
  expect(await stock("bb")).toMatchObject({ titanium: 10000, silicate: 4100 });
  expect((await marketState(a, "aa")).mine[0]).toMatchObject({ lostAmount: 900 });
  expect((await marketState(b, "bb")).mine[0]).toMatchObject({ lostAmount: 750 });
  expect(await reports(a)).toContainEqual(
    expect.objectContaining({ type: "TRADE_DELIVERED", lost: { silicate: 900 } }),
  );
  expect(await reports(b)).toContainEqual(
    expect.objectContaining({
      type: "TRADE_DELIVERED",
      received: { titanium: 250 },
      lost: { titanium: 750 },
    }),
  );
  expect(await prisma.message.count({ where: { title: "Trade overflow", isRead: false } })).toBe(2);
});

it("keeps unsold stock in the tank and pays Flux in full even when the buyer overflows", async () => {
  await prisma.spaceObject.update({ where: { id: "aa" }, data: { isotope: 9900 } });
  const held = await postOffer(a, {
    ...listing,
    give: "isotope",
    giveAmount: 1800,
    want: "flux",
    wantAmount: 1,
  });
  const sale = await postOffer(b, {
    ...listing,
    planetId: "bb",
    give: "isotope",
    giveAmount: 1800,
    want: "flux",
    wantAmount: 1,
  });
  const { arrivesAt } = await acceptOffer(a, { ...buy(sale.id), planetId: "aa" });
  await settleMarket(arrivesAt);
  expect((await stock("aa")).isotope).toBe(8200);
  expect(await flux(b)).toBe(4);
  expect(await reports(a)).toContainEqual(
    expect.objectContaining({ received: { isotope: 100 }, lost: { isotope: 1700 } }),
  );
  await cancelOffer(a, held.id);
  expect((await stock("aa")).isotope).toBe(10000);
});

it("keeps producing during transit and lets the player make space before arrival", async () => {
  const { id } = await postOffer(a, listing);
  const { arrivesAt } = await acceptOffer(b, buy(id));
  await prisma.planetBuilding.create({
    data: { planetId: "aa", type: "SILICATE_MINE", level: 20 },
  });
  await prisma.spaceObject.update({ where: { id: "aa" }, data: { silicate: 9100 } });
  const board = await marketState(a, "aa");
  expect(board.space.silicate).toBe(900);
  expect(board.mine[0]).toMatchObject({ overflow: { amounts: { silicate: 900 } } });
  await prisma.spaceObject.update({ where: { id: "aa" }, data: { updatedAt: new Date(0) } });
  expect((await marketState(a, "aa")).stock.silicate).toBe(10000);
  await prisma.spaceObject.update({
    where: { id: "aa" },
    data: { silicate: 500, updatedAt: new Date() },
  });
  expect((await marketState(a, "aa")).mine[0].overflow).toBeUndefined();
  await settleMarket(arrivesAt);
  expect((await stock("aa")).silicate).toBeGreaterThanOrEqual(1400);
  expect((await marketState(a, "aa")).mine[0].lostAmount).toBe(0);
});

it("predicts overflow across a shipment, trade and later returning fleet in arrival order", async () => {
  const { id } = await postOffer(a, listing);
  await prisma.spaceObject.update({ where: { id: "home" }, data: { silicate: 4640 } });
  const trip = await send(a, {
    from: "home",
    to: "aa",
    requestId: "supply",
    cargo: { titanium: 0, isotope: 0, silicate: 4640 },
  });
  await prisma.freight.update({
    where: { id: trip.id },
    data: { dueAt: new Date(Date.now() + 10000) },
  });
  const { arrivesAt } = await acceptOffer(b, buy(id));
  await prisma.fleetMovement.create({
    data: {
      userId: a,
      originId: "aa",
      missionType: "MINE",
      status: "RETURNING",
      arrivalTime: new Date(),
      returnArrivalTime: new Date(+arrivesAt + 30000),
      resources: { create: { type: "SILICATE", amount: 77 } },
    },
  });
  expect((await freightState(a, "home", "aa")).active[0].overflow).toBeUndefined();
  expect((await marketState(a, "aa")).mine[0]).toMatchObject({
    overflow: { amounts: { silicate: 540 } },
  });
  expect((await fleetService.getMovementsForUser(a))[0]).toMatchObject({
    overflow: { planet: "aa", amounts: { silicate: 77 } },
  });
  await prisma.spaceObject.update({ where: { id: "aa" }, data: { silicate: 9000 } });
  expect((await freightState(a, "home", "aa")).active[0]).toMatchObject({
    overflow: { amounts: { silicate: 3640 } },
  });
});

it("releases both versions of incoming reservations without releasing unsold goods", async () => {
  const { id } = await postOffer(a, listing);
  const purchase = { receive: 400, pay: 360, remaining: 1000 };
  const { arrivesAt } = await acceptOffer(b, { ...buy(id), purchase });
  await prisma.planet.update({
    where: { id: "aa" },
    data: { marketRoom: { titanium: 600, silicate: 900 } },
  });
  await prisma.planet.update({ where: { id: "bb" }, data: { marketRoom: { titanium: 400 } } });
  expect(await upgradeMarketRoom()).toBe(2);
  expect(await upgradeMarketRoom()).toBe(0);
  expect((await marketState(a, "aa")).space).toMatchObject({ titanium: 5400, silicate: 5000 });
  expect((await marketState(b, "bb")).space.titanium).toBe(5000);
  await cancelOffer(a, id);
  await settleMarket(arrivesAt);
  expect(await stock("aa")).toMatchObject({ titanium: 4600, silicate: 5360 });
  expect((await stock("bb")).titanium).toBe(5400);
});

it.each([true, false])(
  "holds Flux on the correct side and pays exactly once, maker pays = %s",
  async (makerPays) => {
    const terms = makerPays
      ? ({ give: "flux", giveAmount: 1, want: "isotope", wantAmount: 1700 } as const)
      : ({ want: "flux", wantAmount: 1, give: "isotope", giveAmount: 1700 } as const);
    const { id } = await postOffer(a, { ...listing, ...terms });
    const { arrivesAt } = await acceptOffer(b, buy(id));
    expect((await flux(a)) + (await flux(b))).toBe(5);
    expect((await marketState(b, "bb")).free).toBe(makerPays ? 8300 : 10000);
    await settleMarket(arrivesAt);
    await settleMarket(arrivesAt);
    expect(await flux(makerPays ? b : a)).toBe(4);
    expect((await stock(makerPays ? "aa" : "bb")).isotope).toBe(6700);
    expect(await prisma.fluxTrade.count()).toBe(0);
  },
);

it("refunds held Flux on conquest and returns surviving goods using freight", async () => {
  const { id } = await postOffer(a, {
    ...listing,
    give: "flux",
    giveAmount: 1,
    want: "isotope",
    wantAmount: 2000,
  });
  const { arrivesAt } = await acceptOffer(b, buy(id));
  await prisma.$transaction((tx) => losePort(tx, "aa", new Date(+arrivesAt - 60000)));
  expect(await flux(a)).toBe(3);
  expect((await marketState(b, "bb")).free).toBe(8000);
  await settleMarket(arrivesAt);
  await settleFreight(new Date(+arrivesAt + 1900000));
  expect(await reports(a)).toContainEqual(
    expect.objectContaining({
      type: "TRADE_FAILED",
      refunded: { flux: 1 },
    }),
  );
  expect(await reports(b)).toContainEqual(
    expect.objectContaining({
      type: "TRADE_FAILED",
      returning: { isotope: 2000 },
      returnsAt: expect.any(String),
    }),
  );
  expect((await stock("bb")).isotope).toBe(5000);
  expect((await marketState(b, "bb")).free).toBe(10000);
  expect((await stock("aa")).isotope).toBe(5000);
});

it("uses common speed research, respects range and freezes accepted times", async () => {
  await prisma.researchedNode.create({ data: { userId: a, nodeId: "FAST_FREIGHT" } });
  expect((await freightState(a, "aa", "home")).seconds).toBe(930);
  const { id } = await postOffer(a, { ...listing, maxSeconds: 930 });
  expect((await marketState(b, "bb")).offers).toHaveLength(0);
  await expect(acceptOffer(b, buy(id))).rejects.toThrow("range");
  await prisma.researchedNode.create({ data: { userId: b, nodeId: "FAST_FREIGHT" } });
  expect((await marketState(b, "bb")).offers[0].seconds).toBe(930);
  await acceptOffer(b, { ...buy(id), seconds: 930 });
  const flight = await prisma.marketOffer.findUniqueOrThrow({ where: { id } });
  expect(+flight.sourceReturn! - +flight.acceptedAt!).toBe(1860000);
});

it("shares bookings with automatic balancing and restores capacity on withdrawal", async () => {
  await prisma.researchedNode.create({ data: { userId: a, nodeId: "AUTO_FREIGHT" } });
  await prisma.spaceObject.update({
    where: { id: "aa" },
    data: { titanium: 10000, isotope: 10000 },
  });
  const { id } = await postOffer(a, { ...listing, giveAmount: 8000, wantAmount: 4000 });
  await balance(a, { ids: ["aa", "home"], role: "both", group: null });
  await balanceDue();
  expect(await prisma.freight.count()).toBe(0);
  await cancelOffer(a, id);
  await balance(a, { ids: ["aa", "home"], role: "both", group: null });
  await balanceDue();
  expect(await prisma.freight.count()).toBe(1);
});

it("uses actual NPC stock and accepts from the authenticated market", async () => {
  await prisma.user.update({ where: { id: b }, data: { isNpc: true } });
  expect(await maintainNpcOffers()).toBe(1);
  expect(await maintainNpcOffers()).toBe(0);
  const path = "/api/trading/freight/market";
  const { body } = await request(app)
    .get(path + "?planetId=aa")
    .expect(200);
  expect(body.offers).toHaveLength(1);
  expect((await stock("bb")).titanium).toBe(4000);
  await request(app)
    .post(path + "/accept")
    .send({ id: body.offers[0].id, planetId: "aa", seconds: 1830 })
    .expect(200);
  await request(app)
    .post(path + "/accept")
    .send({ id: body.offers[0].id, planetId: "aa", seconds: 1830 })
    .expect(400);
});

it("enforces inclusive price limits and rejects malformed terms", async () => {
  for (const wantAmount of [338, 1350]) validateTerms({ ...terms, wantAmount });
  for (const wantAmount of [337, 1351, -1, 1.2, NaN])
    expect(() => validateTerms({ ...terms, wantAmount })).toThrow();
  await expect(postOffer(a, { ...listing, want: "titanium" })).rejects.toThrow();
  await expect(postOffer(a, { ...listing, planetId: "bb" })).rejects.toThrow();
  expect(await prisma.marketOffer.count()).toBe(0);
});

it("keeps the previous balance revision replayable and gates the new research", () => {
  const previous = materialize(require("../../../balance/first-light-v7.json"));
  expect(previous.tech.FAST_FREIGHT).toBeUndefined();
  expect(materialize(current).tech.FAST_FREIGHT).toMatchObject({
    requirements: ["AUTO_FREIGHT"],
    costFlux: 180,
    buildTimeInSeconds: 21600,
  });
});
it("closes offers on reset, refunds the other commander and leaves storage free", async () => {
  const { id } = await postOffer(a, {
    ...listing,
    give: "isotope",
    giveAmount: 1800,
    want: "flux",
    wantAmount: 1,
  });
  await acceptOffer(b, buy(id));
  const { riftJoinedAt } = await prisma.user.findUniqueOrThrow({ where: { id: a } });
  await resetPlayer(a, riftJoinedAt.toISOString());
  expect(await flux(b)).toBe(3);
  expect((await marketState(b, "bb")).space.isotope).toBe(5000);
  expect((await prisma.marketOffer.findUniqueOrThrow({ where: { id } })).phase).toBe("FAILED");
});

it.each([true, false])(
  "resolves a deleted partner's trade once, including worker replay (seller paid Flux = %s)",
  async (sellerPaidFlux) => {
    await prisma.user.updateMany({
      where: { id: { in: [a, b] } },
      data: { isSetupComplete: true },
    });
    const terms = sellerPaidFlux
      ? ({ give: "flux", giveAmount: 1, want: "isotope", wantAmount: 1700 } as const)
      : ({ want: "flux", wantAmount: 1, give: "isotope", giveAmount: 1700 } as const);
    const { id } = await postOffer(a, { ...listing, ...terms });
    const { arrivesAt } = await acceptOffer(b, buy(id));
    expect(await getMessages(b)).toEqual([]);
    expect(JSON.stringify(await getMessages(b, { folder: "trade" }))).toContain(profileKey(a));
    await deleteUser(a);
    await settleMarket(arrivesAt);
    await settleMarket(arrivesAt);
    await settleFreight(new Date(+arrivesAt + 1900000));
    expect(await flux(b)).toBe(3);
    expect((await stock("bb")).isotope).toBe(5000);
    expect(await reports(a)).toHaveLength(0);
    expect(await reports(b)).toHaveLength(2);
    expect(await reports(b)).toContainEqual(
      expect.objectContaining({
        type: "TRADE_FAILED",
        ...(sellerPaidFlux ? { returning: { isotope: 1700 } } : { refunded: { flux: 1 } }),
        target: expect.objectContaining({ name: "aa", x: 0, y: 0 }),
      }),
    );
    expect(await getMessages(b)).toMatchObject([{ title: "Trade interrupted", isRead: false }]);
    expect(JSON.stringify(await getMessages(b, { folder: "trade" }))).not.toContain(profileKey(a));
  },
);

it("credits an overdue shipment before a later ownership change", async () => {
  const { id } = await postOffer(a, listing);
  const { arrivesAt } = await acceptOffer(b, buy(id));
  await prisma.$transaction((tx) => losePort(tx, "aa", new Date(+arrivesAt + 1000)));
  expect((await stock("bb")).titanium).toBe(6000);
  expect((await stock("aa")).silicate).toBe(5900);
  expect((await marketState(b, "bb")).free).toBe(9100);
});

it.each([
  [999, "999"],
  [1000, "1.000"],
] as const)("formats %i remaining goods in partial trade messages", async (left, display) => {
  const giveAmount = left + 1000;
  const { id } = await postOffer(a, { ...listing, giveAmount, wantAmount: giveAmount });
  await acceptOffer(b, {
    ...buy(id),
    purchase: { remaining: giveAmount, receive: 1000, pay: 1000 },
  });
  expect(await reports(a)).toMatchObject([
    {
      message: `Part of your offer sold. ${display} titanium remains on the market.`,
      sent: { titanium: 1000 },
      expected: { silicate: 1000 },
    },
  ]);
  expect(await reports(b)).toMatchObject([
    { message: "You accepted this offer. Delivery is underway." },
  ]);
});

it("splits a listing among buyers and refunds only its unfilled balance", async () => {
  const { id } = await postOffer(a, listing);
  const order = (remaining: number, receive: number) => ({
    ...buy(id),
    purchase: { remaining, receive, pay: receive * 0.9 },
  });
  const first = await acceptOffer(b, order(1000, 400));
  expect(first.id).not.toBe(id);
  expect(await postOffer(a, listing)).toEqual({ id });
  await expect(postOffer(a, { ...listing, giveAmount: 600, wantAmount: 540 })).rejects.toThrow(
    "already",
  );
  await expect(acceptOffer(b, order(1000, 400))).rejects.toThrow("changed");
  await expect(acceptOffer(b, buy(id))).rejects.toThrow("changed");
  expect((await marketState(a, "aa")).mine).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id,
        phase: "OPEN",
        sendAmount: 600,
        receiveAmount: 540,
        listedAmount: 1000,
      }),
      expect.objectContaining({
        id: first.id,
        phase: "TRANSIT",
        sendAmount: 400,
        receiveAmount: 360,
      }),
    ]),
  );
  expect(await marketState(a, "aa")).toMatchObject({
    free: 9000,
    space: { titanium: 5400, silicate: 5000 },
  });
  expect((await marketState(c, "cc")).offers[0]).toMatchObject({
    giveAmount: 600,
    wantAmount: 540,
  });
  const second = await acceptOffer(c, { ...order(600, 200), planetId: "cc" });
  await cancelOffer(a, id);
  expect((await stock("aa")).titanium).toBe(4400);
  expect(await marketState(a, "aa")).toMatchObject({
    free: 9400,
    space: { titanium: 5600, silicate: 5000 },
  });
  expect((await stock("bb")).silicate).toBe(4640);
  expect((await stock("cc")).silicate).toBe(4820);
  await settleMarket(second.arrivesAt);
  await settleMarket(second.arrivesAt);
  expect((await stock("bb")).titanium).toBe(5400);
  expect((await stock("cc")).titanium).toBe(5200);
  expect((await stock("aa")).silicate).toBe(5540);
  expect(await reports(a)).toHaveLength(4);
  expect((await marketState(a, "aa")).free).toBe(9400);
});

it("limits purchases to the quoted affordable part and serializes stale concurrent requests", async () => {
  await prisma.spaceObject.update({ where: { id: "bb" }, data: { silicate: 360 } });
  const { id } = await postOffer(a, listing);
  const board = await marketState(b, "bb");
  expect(board.offers[0].blocked).toBeNull();
  const purchase = board.offers[0].quotes.slice(-1)[0];
  expect(purchase).toEqual({ receive: 400, pay: 360, remaining: 1000 });
  for (const change of [
    { pay: 0 },
    { receive: -1 },
    { pay: 1 },
    { receive: 1.5 },
    { remaining: 600 },
    { receive: 1001 },
  ]) {
    await expect(
      acceptOffer(b, { ...buy(id), purchase: { ...purchase, ...change } }),
    ).rejects.toThrow();
  }
  await expect(acceptOffer(b, buy(id))).rejects.toThrow("silicate");
  const results = await Promise.allSettled([
    acceptOffer(b, { ...buy(id), purchase }),
    acceptOffer(c, { ...buy(id), planetId: "cc", purchase }),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect((await prisma.marketOffer.findUniqueOrThrow({ where: { id } })).giveAmount).toBe(600);
  expect(await reports(a)).toHaveLength(1);
  const final = (await marketState(c, "cc")).offers[0].quotes.slice(-1)[0];
  expect((await acceptOffer(c, { ...buy(id), planetId: "cc", purchase: final })).id).toBe(id);
  await settleMarket(new Date(Date.now() + 3600000));
  expect(
    await prisma.spaceObject.aggregate({ _sum: { titanium: true, silicate: true } }),
  ).toMatchObject({ _sum: { titanium: 15000, silicate: 10360 } });
});

it("splits whole Flux and returns only the unfilled goods on a raid", async () => {
  const { id } = await postOffer(a, {
    ...listing,
    give: "isotope",
    giveAmount: 3401,
    want: "flux",
    wantAmount: 2,
  });
  const o = (await marketState(b, "bb")).offers[0];
  expect(o.quotes).toEqual([
    { remaining: 3401, receive: 1701, pay: 1 },
    { remaining: 3401, receive: 3401, pay: 2 },
  ]);
  const { arrivesAt } = await acceptOffer(b, { ...buy(id), purchase: o.quotes[0] });
  await prisma.$transaction((tx) => interruptOffers(tx, "aa", "Raided", true));
  expect((await stock("aa")).isotope).toBe(3299);
  await settleMarket(arrivesAt);
  expect(await flux(a)).toBe(4);
  expect(await flux(b)).toBe(2);
  expect((await stock("bb")).isotope).toBe(6701);
  expect(await prisma.fluxTrade.count()).toBe(0);
});

it("returns held Flux correctly when a partly sold listing loses its planet", async () => {
  const { id } = await postOffer(a, {
    ...listing,
    give: "flux",
    giveAmount: 3,
    want: "isotope",
    wantAmount: 4800,
  });
  const purchase = (await marketState(b, "bb")).offers[0].quotes[0];
  const { arrivesAt } = await acceptOffer(b, { ...buy(id), purchase });
  await prisma.$transaction((tx) => losePort(tx, "aa", new Date(+arrivesAt - 1000)));
  expect(await flux(a)).toBe(3);
  await settleFreight(new Date(+arrivesAt + 1900000));
  expect((await stock("bb")).isotope).toBe(5000);
  expect((await marketState(b, "bb")).free).toBe(10000);
});

it("quotes the example rate and conserves odd amounts across repeated partial fills", () => {
  const example = {
    ...terms,
    give: "isotope",
    want: "titanium",
    giveAmount: 5000,
    wantAmount: 13000,
  } as const;
  expect(portions(example)).toContainEqual({ receive: 400, pay: 1040, remaining: 5000 });
  for (const wantAmount of [338, 499, 900, 1349, 1350]) {
    const f = { ...terms, initialGive: 1000, initialWant: wantAmount, wantAmount };
    let pay = 0,
      received = 0;
    for (let i = 0; i < 101 && f.giveAmount; i++) {
      const [q] = portions(f);
      validateTerms({ ...terms, giveAmount: q.receive, wantAmount: q.pay });
      f.giveAmount -= q.receive;
      f.wantAmount -= q.pay;
      received += q.receive;
      pay += q.pay;
      if (f.giveAmount) validateTerms(f);
    }
    expect([received, pay]).toEqual([1000, wantAmount]);
  }
});
