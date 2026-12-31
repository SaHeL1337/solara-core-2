import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { mines } from "../../config/balance";
import { outpost } from "../frontier/pirates";
import { postOffer } from "../market/market";
import { frontier, mining, supply, train, type Propose } from "./economy";
import { observe, type View } from "./observe";
import { execute } from "./execute";
import { startingRoster } from "./scheduler";
import { conflictStats } from "./admin";
import { assignStyles, routines, settings, styles, type Choice } from "./rules";

function actions(fn: Propose, view: View) {
  const choices: Choice[] = [];
  fn(view, choices, []);
  return choices;
}

async function setup() {
  const bot = await prisma.botPilot.create({
    data: { id: "pilot", style: "Builder", routine: "Regular" },
  });
  for (const id of ["pilot", "seller"]) {
    await prisma.user.create({
      data: {
        id,
        displayName: id,
        isNpc: id === "pilot",
        isSetupComplete: true,
        playerClass: "Harvester",
        colonyLicenses: 2,
      },
    });
    await prisma.spaceObject.create({
      data: {
        id,
        type: "PLANET",
        name: id,
        x: id === "pilot" ? 0 : -5,
        y: 0,
        titanium: id === "pilot" ? 16700 : 10000,
        silicate: 13500,
        isotope: id === "pilot" ? 5000 : 12000,
        planet: {
          create: {
            ownerId: id,
            storageCapacity: 16700,
            populationCapacity: 2000,
            population: 500,
            buildings: {
              create: [
                ...mines.map((type) => ({ type, level: 10 })),
                { type: "SHIPYARD", level: 3 },
                { type: "TRADING_HUB", level: 2 },
              ],
            },
            ships: {
              create: [
                { type: "FIGHTER", count: 12 },
                { type: "MINER", count: 10 },
              ],
            },
          },
        },
      },
    });
  }
  return async () => {
    const now = Date.now();
    return (await observe(bot, settings([], now), now))!;
  };
}

it("spreads every style across all three schedules independently of row order", () => {
  const pilots = startingRoster(150).map(([id, routine]) => ({ id, routine }));
  const map = assignStyles(pilots);
  expect(map).toEqual(assignStyles([...pilots].reverse()));
  for (const routine of routines) {
    const group = pilots.filter((p) => p.routine === routine);
    const sizes = styles.map((s) => group.filter((p) => map.get(p.id) === s).length);
    expect(Math.min(...sizes)).toBeGreaterThan(0);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  }
});

it("reports protection and hostile launches by original target, excluding neutral raids", async () => {
  await setup();
  await prisma.provocation.create({ data: { id: "pilot", at: new Date() } });
  const attack = {
    userId: "pilot",
    targetOwner: "seller",
    arrivalTime: new Date(),
    missionType: "ATTACK",
  } as const;
  await prisma.fleetMovement.createMany({
    data: [
      attack,
      attack,
      { ...attack, missionType: "SCAN" },
      { ...attack, targetOwner: "SYSTEM" },
      { ...attack, startTime: new Date(Date.now() - 25 * 3600000) },
      { ...attack, userId: "seller", targetOwner: "pilot", missionType: "CONQUER" },
    ],
  });
  expect(await conflictStats()).toMatchObject({
    active: 2,
    protected: 1,
    nextExpiry: expect.any(Date),
    launches: [
      { bot: true, rival: false, raids: 2, scans: 1, peak: 2, targets: 1 },
      { bot: false, rival: true, raids: 0, conquests: 1, peak: 1, targets: 1 },
    ],
  });
});

it("uses the delayed arrival and rolls back an outdated forecast before losing Fighters", async () => {
  const read = await setup();
  await prisma.user.update({ where: { id: "pilot" }, data: { colonyLicenses: 1 } });
  const now = Date.now();
  await prisma.spaceObject.create({
    data: {
      id: "camp",
      type: "SITE",
      x: 12,
      y: 0,
      ...outpost("camp"),
      siteEnds: new Date(now + 720000),
      reinforceAt: new Date(now + 495000),
    },
  });
  const v = await read();
  const order = actions(frontier, { ...v, launchAt: v.now + 25000 })[0];
  expect(order.action).toMatchObject({ expectedOutpost: "Pirate hideout", ships: { FIGHTER: 7 } });
  const early = actions(frontier, v)[0];
  expect(early.action).toMatchObject({ expectedOutpost: "Pirate camp", ships: { FIGHTER: 4 } });
  expect(
    actions(frontier, {
      ...v,
      launchAt: v.now + 25000,
      sites: v.sites.map((s) => ({ ...s, ends: now + 500000 })),
    }),
  ).toHaveLength(0);
  await prisma.spaceObject.update({
    where: { id: "camp" },
    data: { reinforceAt: new Date(now + 470000) },
  });
  await expect(
    prisma.$transaction((tx) => execute(tx, "pilot", "pilot", early.action)),
  ).rejects.toThrow(/reinforcements/);
  expect(await prisma.fleetMovement.count()).toBe(0);
  expect(
    await prisma.planetShip.findFirst({ where: { planetId: "pilot", type: "FIGHTER" } }),
  ).toMatchObject({ count: 12 });
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", order.action));
  expect(await prisma.fleetMovement.count()).toBe(1);
});

it("targets the missing material, spends only surplus, and keeps normal market checks", async () => {
  const read = await setup();
  for (const [x, ti, iso] of [
    [7, 8000, 1000],
    [11, 1000, 8000],
  ]) {
    const id = String(x);
    await prisma.spaceObject.create({
      data: {
        id,
        x,
        y: 0,
        name: id,
        type: "ASTEROID",
        titanium: ti,
        silicate: 1000,
        isotope: iso,
        asteroid: { create: { composition: "Mixed", rarity: 0, initial: 10000, reserve: 1000 } },
      },
    });
  }
  const offer = await postOffer("seller", {
    planetId: "seller",
    give: "isotope",
    giveAmount: 200,
    want: "titanium",
    wantAmount: 500,
    maxSeconds: 3600,
    requestId: "fair",
  });
  const v = await read();
  expect(actions(mining, v).sort((a, b) => b.value - a.value)[0]).toMatchObject({ subject: "11" });
  const trades = actions(supply, v);
  const post = trades.find((c) => c.action.kind === "list")!;
  expect(post.action).toMatchObject({ terms: { give: "titanium", want: "isotope" } });
  if (post.action.kind === "list") expect(post.action.terms.giveAmount).toBeLessThanOrEqual(700);
  const buy = trades.find((c) => c.subject === offer.id)!;
  expect(buy.action.kind).toBe("accept");
  const noSurplus = { ...v, p: { ...v.p, titanium: 16000 } };
  expect(actions(supply, noSurplus)).toHaveLength(0);
  const shortTitanium = {
    ...v,
    p: { ...v.p, titanium: 10000, isotope: 15000 },
    market: { ...v.market!, space: { ...v.market!.space, titanium: 6700 } },
  };
  expect(actions(supply, shortTitanium)[0].action).toMatchObject({
    kind: "list",
    terms: { give: "isotope", want: "titanium", wantAmount: 700 },
  });
  expect(actions(train, { ...v, p: { ...v.p, isotope: 10500 } })[0].action).toMatchObject({
    type: "COLONY_SHIP",
  });
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", buy.action));
  expect((await read()).p.titanium).toBeGreaterThanOrEqual(16000);
  expect(actions(supply, await read())).toHaveLength(0);
});
it("withdraws a listing that locks space needed for a Colony Ship", async () => {
  const read = await setup();
  const offer = await postOffer("pilot", {
    planetId: "pilot",
    give: "titanium",
    giveAmount: 1000,
    want: "isotope",
    wantAmount: 400,
    maxSeconds: 3600,
    requestId: "old",
  });
  const [cancel] = actions(supply, await read());
  expect(cancel.action).toEqual({ kind: "cancel", offer: offer.id });
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", cancel.action));
  expect((await read()).p.titanium).toEqual(16700);
});

it("spends a spare probe on a normal expedition and waits for it to return", async () => {
  const read = await setup();
  await prisma.user.update({ where: { id: "pilot" }, data: { colonyLicenses: 1 } });
  await prisma.planetShip.create({ data: { planetId: "pilot", type: "SCANNER", count: 4 } });
  await prisma.spaceObject.create({
    data: { id: "hole", name: "Black hole", x: 12, y: 0, type: "BLACK_HOLE" },
  });
  const choice = actions(frontier, await read()).find((c) => c.subject === "hole")!;
  expect(choice.action).toMatchObject({
    mission: "EXPLORE",
    ships: { SCANNER: 1 },
    expeditionMode: "RECON",
  });
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", choice.action));
  expect((await read()).p.home.SCANNER).toBe(3);
  expect(actions(frontier, await read()).find((c) => c.subject === "hole")).toBeUndefined();
});
