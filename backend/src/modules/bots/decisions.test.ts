import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { total } from "../mining/rules";
import { mines, ships } from "../../config/balance";
import { outpost } from "../frontier/pirates";
import { marketState, postOffer } from "../market/market";
import { frontier, mining, supply, train, type Propose } from "./economy";
import { observe, type View } from "./observe";
import { execute } from "./execute";
import { plan } from "./planner";
import { profiles, skills, upgradeProfiles } from "./profiles";
import { assess, deployable } from "./strategy";
import { startingRoster } from "./scheduler";
import { conflictStats } from "./admin";
import { profileKey } from "../users/names";
import { explore } from "./military";
import { encounters, historyMs, rivals } from "./rivals";
import { assignStyles, routines, settings, styles, type Choice } from "./rules";

function actions(fn: Propose, view: View) {
  const choices: Choice[] = [];
  fn(view, choices, []);
  return choices;
}

const colonyCost = ships.COLONY_SHIP.cost;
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
        titanium: id === "pilot" ? colonyCost.titanium + 700 : 10000,
        silicate: colonyCost.silicate,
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

const hour = 3600000;
const hostile = (at: number, count = 180, type = "FIGHTER") => ({
  createdAt: new Date(at),
  body: JSON.stringify({
    type: "COMBAT_REPORT",
    missionType: "ATTACK",
    isAttacker: false,
    attackerWon: true,
    attacker: { key: profileKey("seller"), name: "OldName" },
    defender: { key: profileKey("pilot"), name: "pilot" },
    target: { id: "pilot", x: 0, y: 0 },
    origin: { id: "seller" },
    attackerShipsBefore: [{ type, count }],
    defenderShipsBefore: [{ type: "SENTINEL", count: 10 }],
    defenderShipsAfter: {},
    lootedResources: { titanium: 800, silicate: 200, isotope: 0 },
  }),
});

it("remembers overnight attacks separately from pirate spam, groups waves and forgets bait", async () => {
  const read = await setup();
  const now = Date.now();
  const hit = hostile(now - 8 * hour);
  const events = encounters(
    [
      hit,
      hostile(now - historyMs),
      hostile(now, 1),
      hostile(now + 60000),
      hostile(now - 1, 200, "MINER"),
    ],
    "pilot",
    now,
  );
  expect(events).toHaveLength(1);
  expect(encounters([hit], "outsider", now)).toEqual([]);
  expect(rivals(events, now)[0].pressure).toBeLessThan(rivals(events, now - 7 * hour)[0].pressure);
  await prisma.message.createMany({
    data: [
      ...[hit, hostile(+hit.createdAt + 5000), hostile(now - 20 * hour)].map((report) => ({
        ...report,
        senderId: "0",
        recipientId: "pilot",
        category: "ATTACK" as const,
        title: "Raid",
        tags: ["combat", "defense", "defeat"],
      })),
      ...Array.from({ length: 28 }, () => ({
        senderId: "0",
        recipientId: "pilot",
        category: "ATTACK" as const,
        title: "Pirate",
        tags: ["combat"],
        body: JSON.stringify({ type: "FRONTIER", profit: 100 }),
      })),
    ],
  });
  const v = await read();
  expect(v.localRival).toMatchObject({
    runs: 2,
    weapons: "light",
    name: "OldName",
    damage: 3 * (1000 + 10 * total(v.hulls.SENTINEL.cost)),
  });
  const a = assess(v);
  expect(a).toMatchObject({ recovering: false, fortify: true, bulwarks: 0 });
  expect(a.guards).toBeGreaterThan(assess({ ...v, localRival: undefined }).guards);
  expect(
    actions(train, v).some((c) => c.action.kind === "ship" && c.action.type === "SENTINEL"),
  ).toBe(true);
  const defense = { ...v.p, home: { SENTINEL: 40 } };
  expect(deployable(v, defense, "SENTINEL")).toBe(4);
  expect(deployable(v, defense, "SENTINEL", true)).toBeGreaterThan(4);
  expect(actions(explore, v).filter((c) => c.subject === "seller")).toHaveLength(0);

  await prisma.planetBuilding.updateMany({
    where: { planetId: "pilot", type: "SHIPYARD" },
    data: { level: 6 },
  });
  await prisma.user.update({ where: { id: "pilot" }, data: { playerClass: "Bastion" } });
  const bastion = { ...(await read()), memory: { skill: "Competitive" as const } };
  const heavy = { ...bastion, localRival: { ...v.localRival!, weapons: "heavy" } };
  expect(assess(bastion).bulwarks).toBeGreaterThan(assess(heavy).bulwarks);
  expect(assess(heavy).guards).toBeGreaterThan(assess(bastion).guards);
  expect(
    actions(train, bastion).some((c) => c.action.kind === "ship" && c.action.type === "BULWARK"),
  ).toBe(true);
});

it("scouts a renamed attacker, waits for an opening and uses a real paid-for fleet", async () => {
  const read = await setup();
  await prisma.user.updateMany({ data: { riftJoinedAt: new Date(0), colonyLicenses: 1 } });
  await prisma.planetShip.create({ data: { type: "SCANNER", count: 10, planetId: "pilot" } });
  const now = Date.now();
  await prisma.message.create({
    data: {
      ...hostile(now - 9 * hour),
      title: "Raid",
      category: "ATTACK",
      senderId: "0",
      recipientId: "pilot",
      tags: ["combat", "defense", "defeat"],
    },
  });
  const v = await read();
  const target = (v: View) => actions(explore, v).filter((c) => c.subject === "seller");
  expect(target(v)).toMatchObject([
    { activity: "Scan", action: { mode: "DEEP", ships: { SCANNER: 10 } } },
  ]);
  expect(target(v)[0].reason).toContain("OldName");
  const key = profileKey("seller");
  const contacts = [
    { key, scan: true, at: now - hour },
    { key, scan: true, at: now - 2 * hour },
  ];
  expect(target({ ...v, memory: { contacts } })).toEqual([]);
  expect(target({ ...v, policy: settings([{ range: 1 }], now) })).toEqual([]);
  expect(target({ ...v, p: { ...v.p, incoming: 1 } })).toEqual([]);
  const intel = async (returnAt: number | null, age = 60000) => {
    const time = new Date(now - age).toISOString();
    const data = {
      ownerId: "seller",
      shipsOnPlanet: [],
      buildings: [],
      resources: { titanium: 10000, silicate: 1500, isotope: 1000 },
      shipsAway: [
        {
          ships: [{ type: "SENTINEL", count: 120 }],
          returnAt: returnAt && new Date(returnAt).toISOString(),
        },
      ],
      times: { shipsAway: time, shipsOnPlanet: time, buildings: time, resources: time },
    };
    await prisma.scanReport.upsert({
      where: { userId_planetId: { userId: "pilot", planetId: "seller" } },
      create: { userId: "pilot", planetId: "seller", data },
      update: { data },
    });
    return read();
  };
  expect(target(await intel(null))).toEqual([]);
  expect(target(await intel(now + 10000))).toEqual([]);
  expect(target(await intel(now + hour, 2 * hour)).some((c) => c.activity === "Raid")).toBe(false);
  const open = await intel(now + hour);
  const [raid] = target(open);
  expect(raid.reason).toMatch(/Counterraid .*before warships return/);
  expect(raid.action).toMatchObject({ mission: "ATTACK", owner: "seller" });
  expect(target({ ...open, memory: { contacts: [{ key, scan: false, at: now }] } })).toEqual([]);
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", raid.action));
  const after = await read();
  expect(after.p.home.FIGHTER).toBeGreaterThan(0);
  expect(after.p.home.FIGHTER + after.p.away.FIGHTER).toBe(12);
  expect(target(after)).toEqual([]);
});

it("lets experienced pilots coordinate profitable waves only with logistics and safe origins", async () => {
  const read = await setup();
  await prisma.user.updateMany({ data: { riftJoinedAt: new Date(0) } });
  await prisma.spaceObject.create({
    data: {
      id: "port",
      type: "PLANET",
      name: "Port",
      x: -3,
      y: 1,
      planet: { create: { ownerId: "pilot", ships: { create: { type: "FIGHTER", count: 40 } } } },
    },
  });
  const time = new Date().toISOString();
  await prisma.scanReport.create({
    data: {
      userId: "pilot",
      planetId: "seller",
      data: {
        ownerId: "seller",
        shipsOnPlanet: [],
        shipsAway: [],
        buildings: [],
        resources: { titanium: 10000, silicate: 2000, isotope: 3000 },
        times: { shipsAway: time, shipsOnPlanet: time, buildings: time, resources: time },
      },
    },
  });
  const expert = async () => ({ ...(await read()), memory: { skill: "Competitive" as const } });
  const raid = (v: View) => actions(explore, v).find((c) => c.activity === "Raid")!.action;
  const alone = await expert();
  expect(raid(alone)).not.toHaveProperty("waves", expect.any(Array));
  expect(assess(alone).fighters).toBeGreaterThan(
    assess({ ...alone, memory: { skill: "Average" } }).fighters,
  );
  expect(assess({ ...alone, raids: [8000] }).fighters).toBeGreaterThan(assess(alone).fighters);
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "LOGISTICS" } });
  const v = await expert();
  const order = raid(v);
  expect(order).toMatchObject({ sync: true, waves: [{ originId: "pilot" }, { originId: "port" }] });
  expect(
    raid({ ...v, rows: v.rows.map((q) => (q.id === "port" ? { ...q, incoming: 1 } : q)) }),
  ).not.toHaveProperty("waves", expect.any(Array));
  await prisma.$transaction((tx) => execute(tx, v.id, v.p.id, order));
  const launched = await prisma.fleetMovement.findMany({ where: { userId: "pilot" } });
  expect(launched).toHaveLength(2);
  expect(launched[0].arrivalTime).toEqual(launched[1].arrivalTime);
});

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
  const noSurplus = { ...v, p: { ...v.p, titanium: colonyCost.titanium } };
  expect(actions(supply, noSurplus)).toHaveLength(0);
  const shortTitanium = {
    ...v,
    p: { ...v.p, titanium: colonyCost.titanium - 1000, isotope: colonyCost.isotope + 700 },
    market: { ...v.market!, space: { ...v.market!.space, titanium: v.p.storageCapacity - colonyCost.titanium + 1000 } },
  };
  expect(actions(supply, shortTitanium)[0].action).toMatchObject({
    kind: "list",
    terms: { give: "isotope", want: "titanium", wantAmount: 1000 },
  });
  expect(actions(train, { ...v, p: { ...v.p, isotope: colonyCost.isotope } })[0].action).toMatchObject({
    type: "COLONY_SHIP",
  });
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", buy.action));
  expect((await read()).p.titanium).toBeGreaterThanOrEqual(colonyCost.titanium);
  expect(actions(supply, await read())).toHaveLength(0);
});
it("withdraws a listing that locks space needed for a Colony Ship", async () => {
  const read = await setup();
  await prisma.spaceObject.update({
    where: { id: "pilot" },
    data: { titanium: 5000, isotope: 16700 },
  });
  const offer = await postOffer("pilot", {
    planetId: "pilot",
    give: "isotope",
    giveAmount: 1000,
    want: "titanium",
    wantAmount: 2500,
    maxSeconds: 3600,
    requestId: "old",
  });
  const [cancel] = actions(supply, await read());
  expect(cancel.action).toEqual({ kind: "cancel", offer: offer.id });
  await prisma.$transaction((tx) => execute(tx, "pilot", "pilot", cancel.action));
  expect((await read()).p.isotope).toEqual(16700);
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

it("mixes classes and tactics across attendance and skill without changing registration", () => {
  const pilots = startingRoster(150).map(([id, routine, playerClass]) => ({
    id,
    routine,
    playerClass,
  }));
  const result = profiles(pilots);
  expect(profiles([...pilots].reverse())).toEqual(result);
  const all = pilots.map((p) => ({ ...p, ...result.get(p.id)! }));
  expect(skills.map((skill) => all.filter((p) => p.skill === skill).length)).toEqual([
    70, 55, 18, 7,
  ]);
  expect(routines.map((r) => all.filter((p) => p.routine === r).length)).toEqual([70, 55, 25]);
  for (const routine of routines) {
    const group = all.filter((p) => p.routine === routine);
    const sizes = ["Bastion", "Harvester", "Commander"].map(
      (c) => group.filter((p) => p.playerClass === c).length,
    );
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  }
  const legacy = pilots.map((p, i) => (i % 12 === 2 ? { ...p, playerClass: "Commander" } : p));
  const upgraded = profiles(legacy);
  const dedicated = legacy.filter((p) => upgraded.get(p.id)?.routine === "Dedicated");
  for (const c of ["Bastion", "Harvester", "Commander"])
    expect(dedicated.filter((p) => p.playerClass === c).length).toBeGreaterThanOrEqual(8);
  const top = all.filter((p) => p.skill === "Competitive");
  expect(new Set(top.map((p) => p.playerClass)).size).toBe(3);
  expect(new Set(top.map((p) => p.style)).size).toBe(6);
});

it("upgrades existing pilots once, preserving time budgets, retirement, and memory", async () => {
  const read = await setup();
  const memory = { index: 2, goal: "Guard home", recent: [{ key: "list", at: Date.now() }] };
  await prisma.botPilot.update({
    where: { id: "pilot" },
    data: { memory, visits: 2, minutes: 14, due: null },
  });
  const before = await read();
  await upgradeProfiles();
  const after = await prisma.botPilot.findUniqueOrThrow({ where: { id: "pilot" } });
  expect(after).toMatchObject({
    memory: { ...memory, skill: expect.any(String) },
    visits: 2,
    minutes: 14,
    due: null,
  });
  await upgradeProfiles();
  expect(await prisma.botPilot.findUnique({ where: { id: "pilot" } })).toEqual(after);
  expect((await read()).p.home).toEqual(before.p.home);
});

it("learns from the pilot's last ten returns and raids, including pirate replacement costs", async () => {
  const read = await setup();
  for (let i = 0; i < 11; i++) {
    await prisma.fleetMovement.create({
      data: {
        originId: "pilot",
        userId: "pilot",
        missionType: "MINE",
        status: "COMPLETED",
        cargoLimit: 100,
        arrivalTime: new Date(),
        returnArrivalTime: new Date(Date.now() - i * 60000),
        deliveredOre: i === 10 ? 0 : 90,
        resources: { create: { type: "TITANIUM", amount: 100 } },
      },
    });
    await prisma.message.create({
      data: {
        senderId: "0",
        recipientId: "pilot",
        category: "ATTACK",
        title: "Raid",
        createdAt: new Date(Date.now() - i * 60000),
        body: JSON.stringify(
          i === 0
            ? {
                type: "COMBAT_REPORT",
                origin: { id: "pilot" },
                missionType: "ATTACK",
                isAttacker: true,
                attackerWon: true,
                attackerShipsBefore: [{ type: "FIGHTER", count: 2 }],
                attackerShipsAfter: { FIGHTER: 1 },
                lootedResources: { titanium: 600, silicate: 0, isotope: 0 },
              }
            : { type: "FRONTIER", profit: i === 10 ? -10000 : 100 },
        ),
      },
    });
  }
  const v = await read();
  expect(assess(v)).toMatchObject({
    trips: 10,
    yieldPct: 90,
    raids: 10,
    profit: 1500 - total(v.hulls.FIGHTER.cost),
    winning: true,
  });
});

it("grows a busy mining fleet beyond the old cap and turns to storage after overflow", async () => {
  const read = await setup();
  await prisma.spaceObject.create({
    data: {
      id: "field",
      x: 4,
      y: 0,
      name: "Field",
      type: "ASTEROID",
      titanium: 80000,
      asteroid: { create: { composition: "Mixed", rarity: 0, initial: 80000, reserve: 8000 } },
    },
  });
  const base = await read();
  const v: View = {
    ...base,
    style: "Miner",
    memory: { skill: "Competitive" },
    deliveries: [{ cargoLimit: 1000, deliveredOre: 1000, resources: [{ amount: 1000 }] }],
    p: {
      ...base.p,
      home: { FIGHTER: 12 },
      away: { MINER: 120 },
      yard: "SCANNER",
      pending: { SCANNER: 1 },
    },
  };
  const d = plan(v, "growth", "1");
  expect(d.evidence.strategy).toMatchObject({ busy: true, utilization: 100 });
  const action = d.choices.find(
    (c) => c.action.kind === "ship" && c.action.type === "MINER",
  )!.action;
  expect(action.kind === "ship" && action.quantity).toBeGreaterThan(10);
  const idle = assess({ ...v, p: { ...v.p, home: { MINER: 120 }, away: {} } });
  expect(idle.miningGrowth).toBe(0);
  const overflow = plan(
    { ...v, deliveries: [{ cargoLimit: 1000, deliveredOre: 100, resources: [{ amount: 1000 }] }] },
    "growth",
    "1",
  );
  expect(overflow.evidence.strategy).toMatchObject({ miningGrowth: 0, overflow: true });
  expect(
    overflow.choices.some((c) => c.action.kind === "upgrade" && c.action.type === "STORAGE"),
  ).toBe(true);
});

it("takes a real second order before logout without skipping work or overbooking crew", async () => {
  const read = await setup();
  const { p, id } = await read();
  await prisma.$transaction((tx) =>
    execute(tx, id, p.id, { kind: "ship", type: "SCANNER", quantity: 1 }),
  );
  const v = await read();
  const pilot: View = {
    ...v,
    style: "Raider",
    memory: { skill: "Competitive" },
    raids: [2500, 3500],
    until: v.now + 90000,
  };
  for (let i = 0; i < 30 && !assess(pilot).preparing; i++) pilot.until! += 1000;
  const d = plan(pilot, "ready", "1");
  expect(d.evidence.strategy).toMatchObject({ preparing: true, winning: true });
  const choice = d.choices.find((c) => c.action.kind === "ship" && c.action.type === "FIGHTER")!;
  expect(choice.action.kind === "ship" && choice.action.quantity).toBeGreaterThan(10);
  await prisma.$transaction((tx) => execute(tx, id, p.id, choice.action));
  const next = await read();
  expect(next.p.yard).toBe("SCANNER");
  expect(next.p.pending.FIGHTER).toBeGreaterThan(10);
  expect(next.p.population).toBe(
    v.p.population - next.p.pending.FIGHTER * v.hulls.FIGHTER.cost.population!,
  );
  expect(next.p.titanium).toBeLessThan(v.p.titanium);
  expect(actions(train, { ...pilot, p: { ...pilot.p, population: 0 } })).toHaveLength(0);
  expect(actions(train, { ...pilot, p: { ...pilot.p, siege: true } })).toHaveLength(0);
  expect(
    d.choices
      .filter((c) => c.action.kind === "ship")
      .every((c) => c.action.kind === "ship" && v.hulls[c.action.type].meetsRequirements),
  ).toBe(true);
});

it("defers even a funded expansion after defeat and stops spending the home reserve twice", async () => {
  const read = await setup();
  const base = await read();
  const v: View = { ...base, style: "Pioneer", p: { ...base.p, isotope: colonyCost.isotope } };
  const orders = (v: View) =>
    actions(train, v).map((c) => (c.action.kind === "ship" ? c.action.type : ""));
  expect(orders(v)).toEqual(["COLONY_SHIP"]);
  expect(orders({ ...v, style: "Miner" })).not.toContain("COLONY_SHIP");
  const hit = { x: v.p.x, y: v.p.y, attacking: false, won: false, at: v.now, lost: 9000 };
  const lost = { ...v, battles: [hit] };
  expect(assess(lost).recovering).toBe(true);
  expect(orders(lost)).not.toContain("COLONY_SHIP");
  expect(orders(lost)).toContain("SENTINEL");
  expect(orders({ ...v, battles: [{ ...hit, at: v.now - 7 * 3600000 }] })).toEqual(["COLONY_SHIP"]);
  expect(deployable(v, { ...v.p, away: { FIGHTER: 36 } }, "FIGHTER")).toBe(0);
});

it("reacts to a large observed neighbour only while the matching personal report is fresh", async () => {
  const read = await setup();
  const base = await read();
  const scan = async (ownerId: string, age: number) => {
    const data = {
      ownerId,
      times: { shipsOnPlanet: new Date(base.now - age).toISOString() },
      shipsOnPlanet: [{ type: "FIGHTER", count: 300 }],
    };
    await prisma.scanReport.upsert({
      where: { userId_planetId: { userId: "pilot", planetId: "seller" } },
      update: { data },
      create: { userId: "pilot", planetId: "seller", data },
    });
    const v = await read();
    return assess({ ...v, worlds: v.worlds.map((w) => ({ ...w, protected: false })) });
  };
  expect((await scan("seller", 1000)).rival).toBe(true);
  expect((await scan("seller", 3700000)).rival).toBe(false);
  expect((await scan("someoneElse", 1000)).rival).toBe(false);
});

it("prepares researched construction slots and dispatches only if there is time before logout", async () => {
  const read = await setup();
  await prisma.spaceObject.create({
    data: {
      id: "target",
      x: 4,
      y: 0,
      name: "Field",
      type: "ASTEROID",
      titanium: 8000,
      asteroid: { create: { composition: "Mixed", rarity: 0, initial: 8000, reserve: 800 } },
    },
  });
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "QUEUE_1" } });
  const v = await read();
  const pilot: View = {
    ...v,
    style: "Miner",
    memory: { skill: "Competitive" },
    until: v.now + 80000,
    launchAt: v.now + 15000,
  };
  for (let i = 0; i < 30 && !assess(pilot).preparing; i++) pilot.until! += 1000;
  const d = plan(pilot, "queue", "1");
  expect(d.evidence.strategy.preparing).toBe(true);
  expect(d.choices.some((c) => c.activity === "Mining")).toBe(true);
  expect(
    plan({ ...pilot, launchAt: pilot.until }, "queue", "1").choices.some(
      (c) => c.action.kind === "fleet",
    ),
  ).toBe(false);
  expect(d.evidence.slots).toBe(2);
  for (let i = 0; i < 2; i++) {
    const current = plan(
      { ...pilot, ...(await read()), style: "Miner", memory: pilot.memory },
      "queue",
      "1",
    );
    const build = current.choices.find((c) => c.action.kind === "upgrade")!;
    await prisma.$transaction((tx) => execute(tx, v.id, v.p.id, build.action));
  }
  const full = plan({ ...(await read()), style: "Miner" }, "queue", "1");
  expect(full.evidence.slots).toBe(0);
  expect(full.choices.some((c) => c.action.kind === "upgrade")).toBe(false);
});

it("checks actual replacement progress, avoids repeating bad raids and respects administrator exclusions", async () => {
  const read = await setup();
  const base = await read();
  const previous = assess(base).inventory;
  const v: View = {
    ...base,
    style: "Raider",
    memory: {
      skill: "Experienced",
      fleets: { pilot: { at: base.now - 300000, value: previous + 3000 } },
    },
    raids: [-800, -400, 50],
    battles: [
      {
        x: 3,
        y: 7,
        origin: "pilot",
        attacking: true,
        won: false,
        at: base.now - 60000,
        lost: 3000,
      },
    ],
  };
  expect(assess(v)).toMatchObject({ attrition: true, losing: true, change: -3000 });
  expect(assess({ ...v, p: { ...v.p, pending: { FIGHTER: 20 } } }).attrition).toBe(false);
  const restricted = plan(
    { ...v, policy: settings([{ disabled: ["Ships", "Build", "Raid", "Scan"] }], v.now) },
    "admin",
    "1",
  );
  expect(["Ships", "Build", "Raid", "Scan"]).not.toContain(restricted.picked?.activity);
  expect(
    plan({ ...v, policy: settings([{ pause: true }], v.now) }, "paused", "1").picked,
  ).toBeUndefined();
});

it("buys only the useful portion of a large offer and protects reserved colony supplies", async () => {
  const read = await setup();
  await prisma.spaceObject.update({ where: { id: "seller" }, data: { titanium: 2000 } });
  const offer = await postOffer("seller", {
    planetId: "seller",
    give: "isotope",
    giveAmount: 5000,
    want: "titanium",
    wantAmount: 13000,
    requestId: "share",
    maxSeconds: 3600,
  });
  const v = await read();
  const buy = actions(supply, v).find((c) => c.subject === offer.id)!.action;
  expect(buy.kind).toBe("accept");
  if (buy.kind !== "accept") throw Error("No purchase");
  expect(buy.purchase).toMatchObject({ receive: 250, pay: 650, remaining: 5000 });
  await prisma.$transaction((tx) => execute(tx, "pilot", v.p.id, buy));
  expect((await read()).p.titanium).toBeGreaterThanOrEqual(colonyCost.titanium);
  expect(
    (await marketState("seller", "seller")).mine.find((o) => o.phase === "OPEN")?.sendAmount,
  ).toBe(4750);
});

it("discounts overflowing inventory, values better offers and rejects expensive partial purchases", async () => {
  const read = await setup();
  await prisma.user.update({ where: { id: "pilot" }, data: { colonyLicenses: 1 } });
  await prisma.spaceObject.update({ where: { id: "pilot" }, data: { titanium: 16700, isotope: 100 } });
  await prisma.spaceObject.update({ where: { id: "seller" }, data: { titanium: 1000 } });
  const make = (requestId: string, wantAmount: number) =>
    postOffer("seller", {
      requestId,
      give: "isotope",
      want: "titanium",
      giveAmount: 1000,
      wantAmount,
      maxSeconds: 3600,
      planetId: "seller",
    });
  const cheap = await make("sale", 2250);
  const standard = await make("standard", 2500);
  const high = await make("expensive", 4000);
  const v = await read();
  const trades = actions(supply, v);
  expect(trades.find((x) => x.subject === cheap.id)!.value).toBeGreaterThan(
    trades.find((x) => x.subject === standard.id)!.value,
  );
  expect(trades.some((x) => x.subject === high.id)).toBe(false);
  const post = trades.find((x) => x.action.kind === "list")!.action;
  if (post.kind !== "list") throw Error("No listing");
  expect(post.terms.give).toBe("titanium");
  expect(post.terms.want).toBe("isotope");
  expect(post.terms.wantAmount / post.terms.giveAmount).toBeCloseTo(0.36, 2);
});
