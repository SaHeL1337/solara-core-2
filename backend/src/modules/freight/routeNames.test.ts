import { beforeEach, expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { colony } from "../../tests/colony";
import { fleetService } from "../fleet/fleet.service";
import { acceptOffer, marketState, postOffer } from "../market/market";
import { settleMarket } from "../market/settlement";
import { rename } from "../users/names";
import { tradingActivity } from "./activity";
import { freightState, send, settleFreight } from "./freight";
import { activeRouteNames } from "./routeNames";

const me = "test-user-buildings";
const order = { from: "Sol", to: "Luna", requestId: "one",
  cargo: { titanium: 200, silicate: 0, isotope: 0 } };
const stock = (id: string) => prisma.spaceObject.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await colony("Sol", me, 10, {}, { TRADING_HUB: 1 });
  await colony("Luna", me, 25);
  await colony("Vega", "Other", 40, {}, { TRADING_HUB: 1 });
});

it("resolves active endpoints by ID across retries and consecutive renames, freezing history", async () => {
  await rename(me, "Twin", "Sol");
  await rename(me, "Twin", "Luna");
  const [trip] = await Promise.all([send(me, order), rename(me, "Helios", "Sol")]);
  await prisma.freight.update({ where: { id: trip.id }, data: { origin: "Legacy", destination: "Legacy" } });
  const expected = { id: trip.id, origin: "Helios", destination: "Twin", cargo: order.cargo };
  expect((await freightState(me, "Sol", "Luna")).active).toMatchObject([expected]);
  expect(await send(me, order)).toMatchObject(expected);
  await expect(rename("Other", "Wrong", "Sol")).rejects.toThrow();
  await expect(rename(me, "Bad name", "Luna")).rejects.toThrow();
  expect((await tradingActivity(me, "Luna", 0)).trading.entries).toMatchObject([{ trip: expected }]);
  await Promise.all([rename(me, "Home", "Sol"), rename(me, "Port", "Luna")]);
  await Promise.all([settleFreight(trip.arrivesAt), settleFreight(trip.arrivesAt)]);
  const message = await prisma.message.findFirstOrThrow({ where: { recipientId: me } });
  await rename(me, "Haven", "Sol");
  await rename(me, "Outpost", "Luna");
  expect((await freightState(me, "Sol", "")).active).toMatchObject([
    { origin: "Haven", destination: "Outpost", phase: "RETURNING", returnsAt: trip.returnsAt },
  ]);
  await settleFreight(trip.returnsAt);
  await rename(me, "After", "Luna");
  expect((await freightState(me, "Sol", "")).recent[0].destination).toBe("Outpost");
  expect((await prisma.message.findUniqueOrThrow({ where: { id: message.id } })).body).toBe(message.body);
  expect((await stock("Luna")).titanium).toBe(3200);
  expect((await freightState(me, "Sol", "")).origin.free).toBe(10000);
});

it("repairs automatic freight labels and preserves a missing port's last name", async () => {
  const trip = await send(me, order);
  await prisma.freight.update({ where: { id: trip.id }, data: { automatic: true, destination: "Old" } });
  await prisma.planet.update({ where: { id: "Sol" }, data: { freightStatus: "Sent to Old" } });
  const state = await freightState(me, "Sol", "");
  expect(state.origin.status).toBe("Sent to Luna");
  expect(state.active[0].destination).toBe("Luna");
  const missing = { ...trip, destinationId: "deleted", destination: "LastKnown" };
  await activeRouteNames([missing], []);
  expect(missing.destination).toBe("LastKnown");
});

it("updates both sides of partial trades, subsequent fills and returning cargo", async () => {
  const { id } = await postOffer(me, { planetId: "Sol", requestId: "first", give: "titanium",
    giveAmount: 1000, want: "silicate", wantAmount: 900, maxSeconds: 1830 });
  async function buy(partial: boolean) {
    const offer = (await marketState("Other", "Vega")).offers.find((o) => o.id === id)!;
    const purchase = partial ? offer.quotes[0] : offer.quotes[offer.quotes.length - 1];
    return acceptOffer("Other", { planetId: "Vega", id, seconds: offer.seconds, purchase });
  }
  const first = await buy(true);
  await rename(me, "Helios", "Sol");
  await rename("Other", "Star", "Vega");
  await prisma.marketOffer.updateMany({ data: { sourceName: "Legacy" } });
  expect((await marketState("Other", "Vega")).mine[0].other).toBe("Helios");
  expect((await marketState(me, "Sol")).mine.find((f) => f.id === first.id)?.other).toBe("Star");
  const last = await buy(false);
  expect((await prisma.marketOffer.findUniqueOrThrow({ where: { id } })).sourceName).toBe("Helios");
  await Promise.all([settleMarket(last.arrivesAt), settleMarket(last.arrivesAt)]);
  await rename(me, "NewSol", "Sol");
  await rename("Other", "NewVega", "Vega");
  for (const [user, planet, other] of [[me, "Sol", "NewVega"], ["Other", "Vega", "NewSol"]]) {
    const market = await marketState(user, planet);
    expect(market.mine).toHaveLength(2);
    expect(market.mine.every((f) => f.phase === "DELIVERED" && f.other === other)).toBe(true);
    expect((await tradingActivity(user, planet, 1)).trading.entries).toMatchObject([
      { trade: { other } }, { trade: { other } },
    ]);
  }
  expect((await stock("Vega")).titanium).toBe(4000);
  expect((await stock("Sol")).silicate).toBe(3900);
});

it("invalidates the movement version and incoming labels on rename, including a return", async () => {
  const fleet = await prisma.fleetMovement.create({ data: { missionType: "ATTACK", userId: me,
    originId: "Sol", targetId: "Vega", targetOwner: "Other", arrivalTime: new Date(Date.now() + 100000) } });
  const poll = async (version: string) =>
    (await request(app).get("/api/fleet/movements").query({ version }).expect(200)).body;
  const before = await poll("initial");
  expect((await poll(before.version)).data).toBeUndefined();
  await rename("Other", "Starlight", "Vega");
  const after = await poll(before.version);
  expect(after.data[0].target).toMatchObject({ name: "Starlight", id: "Vega", x: 40 });
  expect((await fleetService.incoming("Other"))[0].target.name).toBe("Starlight");
  await prisma.fleetMovement.update({ where: { id: fleet.id }, data: { status: "RETURNING" } });
  const returning = await poll(after.version);
  await rename(me, "Home", "Sol");
  expect((await poll(returning.version)).data[0]).toMatchObject({
    origin: { name: "Home", id: "Sol" }, status: "RETURNING", targetId: "Vega",
  });
});
