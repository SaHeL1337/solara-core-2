import { expect, it } from "vitest";
import {
  player,
  button,
  submit,
  fits,
  advance,
  inventory,
  stock,
  arrive,
  pendingTarget,
} from "./game";
import { prisma } from "../../lib/prisma";
import { jobService } from "../../modules/jobs/job.service";
import { finishBuildings, finishShips } from "../../modules/jobs/production";
import { gameConfig, ships } from "../../config/balance";
import { materials, total } from "../../modules/mining/rules";
import { colony, launch, planet, movement, reports } from "./universe";
import { settleMarket } from "../../modules/market/settlement";
import { marketState } from "../../modules/market/market";

for (const width of [1366, 390])
  it("registers, researches, constructs and builds miners at " + width + "px", async () => {
    const page = await player("rookie", width);
    await page.goto("/dashboard");

    const field = page.getByLabel("Commander name", { exact: true });
    const suggested = await field.inputValue();
    expect(suggested).toMatch(/^[a-zA-Z0-9]{2,16}$/);
    await fits(page);
    await field.press("Enter");
    await page.getByText("Choose your class").waitFor();
    expect(await page.getByRole("radio", { name: /Harvester/ }).isChecked()).toBe(true);
    await submit(page, "users/setup", () => page.keyboard.press("Enter"));
    await page.getByText("Planet activity", { exact: true }).first().waitFor();
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: "rookie" },
      include: { planets: true },
    });
    expect(user).toMatchObject({
      displayName: suggested,
      playerClass: "Harvester",
      isSetupComplete: true,
      flux: 1,
    });
    expect(user.planets).toHaveLength(1);
    const home = user.planets[0];
    const initial = await stock(home.id);
    for (const k of materials) expect(initial[k]).toBe(gameConfig.newPlayerSetup[k]);
    await fits(page);
    await page.goto("/buildings");
    await page.getByRole("link", { name: /Extend queue/ }).click();
    await submit(page, "techtree/research", () => button(page, "Start research").click());
    const research = await prisma.researchQueue.findFirstOrThrow();
    expect(research.nodeId).toBe("QUEUE_1");
    expect((await prisma.user.findFirstOrThrow({ where: { id: "rookie" } })).flux).toBe(0);
    await advance(research.finishedAt);
    await jobService.processCompletedResearch();
    await page.goto("/buildings");
    await page.getByText("0/2", { exact: true }).waitFor();
    const mine = page.locator("#TITANIUM_MINE");
    await submit(page, "buildings/queue", () => button(mine, "Build").click());
    const yard = page.locator("#SHIPYARD");
    await submit(page, "buildings/queue", () =>
      yard.getByRole("button", { name: /Queue/ }).click(),
    );
    await page.getByText("2/2", { exact: true }).waitFor();
    await fits(page);
    const orders = await prisma.buildingQueue.findMany({ orderBy: { position: "asc" } });
    expect(orders.map((o) => o.status)).toEqual(["BUILDING", "PENDING"]);
    await advance(orders[1].finishedAt!);
    await finishBuildings();
    await finishBuildings();
    expect(
      await prisma.planetBuilding.findMany({ where: { planetId: home.id, level: 1 } }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "TITANIUM_MINE" }),
        expect.objectContaining({ type: "SHIPYARD" }),
      ]),
    );
    await page.goto("/shipyard");
    const qty = page.getByLabel("Miner quantity", { exact: true });
    await qty.fill("2");
    const before = await prisma.planet.findUniqueOrThrow({ where: { id: home.id } });
    const balance = await stock(home.id);
    await submit(page, "ships/queue", () =>
      button(page.locator("article").filter({ has: qty }), "Build").click(),
    );
    const batch = await prisma.shipQueue.findFirstOrThrow();
    expect(batch.quantity).toBe(2);
    const charged = await stock(home.id);
    // Only the titanium mine is running.
    for (const k of ["silicate", "isotope"] as const)
      expect(balance[k] - charged[k]).toBe(2 * ships.MINER.cost[k]);
    await advance(new Date(+batch.startedAt! + 2 * batch.durationSec * 1000));
    await finishShips();
    await finishShips();
    expect(await inventory(home.id, "MINER")).toBe(2);
    expect((await prisma.planet.findUniqueOrThrow({ where: { id: home.id } })).population).toBe(
      before.population - 2 * ships.MINER.cost.population,
    );
    await page.goto("/messages");
    await page.getByText(/Your inbox is clear/).waitFor();
    await button(page, "Activity log").click();
    await page
      .getByText(/Research complete/)
      .first()
      .waitFor();
    expect(await page.getByText(/Shipyard orders complete|Construction complete/).count()).toBe(0);
    expect(await page.locator('.mail-item[data-unread="true"]').count()).toBe(0);
    await fits(page);
    if (width > 600) {
      await button(page, "Log out").click();
      await page.getByText("Log in", { exact: true }).first().waitFor();
      expect(new URL(page.url()).pathname).toBe("/");
    }
  });

it("reserves, exchanges and returns cargo for two commanders exactly once", async () => {
  await colony("Helios", "Aster", 10, {}, { TRADING_HUB: 1 });
  await colony("Luna", "Orion", 22, {}, { TRADING_HUB: 1 });
  const maker = await player("Aster");
  const taker = await player("Orion", 390);
  const market = "/trading?tab=market";
  await maker.goto(market);
  await button(maker, "New offer").click();
  await maker.getByLabel("Amount to give").fill("1000");
  await maker.getByLabel("Amount to receive").fill("900");
  await submit(maker, "trading/freight/market/post", () => button(maker, "Post offer").click());
  expect(await stock("Helios")).toMatchObject({ titanium: 2000, silicate: 3000 });
  expect((await planet("Helios")).marketRoom).toMatchObject({ titanium: 1000, silicate: 0 });
  expect((await marketState("Aster", "Helios")).free).toBe(9000);
  await taker.goto(market);
  const accept = button(taker, "Give 900 Silicate");
  await accept.waitFor();
  await fits(taker);
  await submit(taker, "trading/freight/market/accept", () => accept.click());
  expect(await stock("Luna")).toMatchObject({ titanium: 3000, silicate: 2100 });
  const order = await prisma.marketOffer.findFirstOrThrow({ where: { phase: "TRANSIT" } });
  expect(order.targetId).toBe("Luna");
  expect((await planet("Helios")).marketRoom).toMatchObject({ titanium: 0, silicate: 0 });
  await maker.goto("/messages");
  await maker
    .getByText(/Trade accepted/)
    .first()
    .waitFor();
  await settleMarket(new Date(+order.arrivesAt! - 1));
  expect((await stock("Helios")).silicate).toBe(3000);
  await advance(order.arrivesAt!);
  await Promise.all([settleMarket(), settleMarket()]);
  expect(await stock("Luna")).toMatchObject({ titanium: 4000, silicate: 2100, isotope: 3000 });
  expect(await stock("Helios")).toMatchObject({ titanium: 2000, silicate: 3900, isotope: 3000 });
  expect((await marketState("Orion", "Luna")).free).toBe(9100);
  await advance(new Date(Math.max(+order.sourceReturn!, +order.targetReturn!)));
  for (const [id, home] of [
    ["Aster", "Helios"],
    ["Orion", "Luna"],
  ]) {
    expect((await marketState(id, home)).free).toBe(10000);
    expect((await reports(id, "trade")).map((r) => r.type).sort()).toEqual([
      "TRADE_ACCEPTED",
      "TRADE_DELIVERED",
    ]);
  }
  await taker.goto("/messages");
  await taker.getByText(/Your inbox is clear/).waitFor();
  await button(taker, "Activity log").click();
  await taker
    .getByText(/Trade delivered/)
    .first()
    .waitFor();
  await taker.getByLabel("Filter messages").selectOption("trade");
  await taker
    .getByText(/Trade accepted/)
    .first()
    .waitFor();
  await fits(taker);
  await button(taker, "Inbox").click();
  await taker.getByText(/Your inbox is clear/).waitFor();
});

it("mines from a phone, follows dashboard progress and delivers only extracted ore", async () => {
  await colony("Helios", "Aster", 10, { MINER: 5 });
  await prisma.spaceObject.create({
    data: {
      id: "belt",
      name: "Cinder",
      type: "ASTEROID",
      x: 22,
      y: 10,
      titanium: 5000,
      silicate: 2500,
      isotope: 2500,
      asteroid: { create: { composition: "Mixed", rarity: 2, initial: 10000, reserve: 1000 } },
    },
  });
  const page = await player("Aster", 390);
  await page.goto("/map?x=22&y=10");
  await page
    .locator(".sector-marker")
    .filter({ has: page.getByAltText(/Mixed.*ore/) })
    .tap();
  const mine = button(page, "Send 5 miners");
  await mine.waitFor();
  await fits(page);
  const id = await launch(page, "Send 5 miners");
  expect(await inventory("Helios", "MINER")).toBe(0);
  const fleet = await movement(id);
  await advance(new Date(+fleet.arrivalTime + 60000));
  await jobService.processFleetMovements();
  expect((await movement(id)).status).toBe("OPERATING");
  await page.goto("/dashboard");
  const bar = page.getByLabel("Mining holds filled");
  await bar.waitFor();
  expect(Number(await bar.getAttribute("value"))).toBeGreaterThan(0);
  await page
    .getByRole("link", { name: /Cinder/ })
    .first()
    .click();
  await page.getByLabel("Ore remaining").waitFor();
  await fits(page);
  await advance(new Date(+fleet.arrivalTime + 10 * 60000));
  await jobService.processFleetMovements();
  expect((await movement(id)).status).toBe("RETURNING");
  const field = await stock("belt");
  expect(10000 - total(field)).toBe(fleet.cargoLimit);
  expect(total(await stock("Helios"))).toBe(9000);
  await arrive(id, "returnArrivalTime");
  await jobService.processFleetMovements();
  expect(await inventory("Helios", "MINER")).toBe(5);
  const final = await stock("Helios");
  for (const k of materials)
    expect(final[k] + field[k]).toBe(3000 + (k === "titanium" ? 5000 : 2500));
  expect(await reports("Aster", "mining")).toHaveLength(1);
});

it("scans a garrison and confirms that the combat preview, defender report and raid cargo agree", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 200, SCANNER: 10 });
  await colony(
    "Luna",
    "Orion",
    22,
    { SENTINEL: 20 },
    { PLANETARY_DEFENSE: 3, SHIELD_GENERATOR: 20 },
  );
  const a = await player("Aster"),
    b = await player("Orion", 390);
  const attack = "/fleet?targetX=22&targetY=10&action=ATTACK";
  await a.goto(attack);
  await button(a, "Set unknowns to zero").waitFor();
  expect(await button(a, "Suggest fleet").isDisabled()).toBe(true);
  await a.goto("/map?x=22&y=10&intel=Luna");
  await button(a, "Scan (basic)").waitFor();
  await button(a, "Scan (advanced)").click();
  expect(await a.locator("#probe-count").inputValue()).toBe("5");
  await a.locator("#probe-count").fill("10");
  const probe = await launch(a, "Dispatch probes");
  expect(await movement(probe)).toMatchObject({
    originId: "Helios", targetId: "Luna", scanMode: "STANDARD", missionType: "SCAN",
  });
  expect(await prisma.fleetShip.findMany({ where: { fleetMovementId: probe } }))
    .toMatchObject([{ type: "SCANNER", count: 10 }]);
  await arrive(probe, "operateAt");
  expect((await movement(probe)).status).toBe("OPERATING");
  expect(await prisma.scanReport.count()).toBe(0);
  await arrive(probe);
  expect(await prisma.scanReport.count()).toBe(1);
  await arrive(probe, "returnArrivalTime");
  expect(await inventory("Helios", "SCANNER")).toBe(10);
  await a.goto(attack);
  await a.locator(".battle-plan").getByText("20 ships", { exact: true }).waitFor();
  const { data: estimate } = await submit(a, "fleet/simulate", () =>
    a.getByLabel("Fighter quantity", { exact: true }).fill("100"),
  );
  expect(estimate).toMatchObject({
    attackerWon: true,
    loot: { titanium: 2400, silicate: 2400, isotope: 2400 },
  });
  await a.getByText("Est. Victory").waitFor();
  await fits(a);
  const id = await launch(a);
  await b.goto("/dashboard");
  await b
    .getByText(/Attack inbound/)
    .first()
    .waitFor();
  await arrive(id);
  const losses = 100 - estimate.attackerRemaining.FIGHTER;
  expect(losses).toBeGreaterThan(0);
  expect((await planet("Helios")).population).toBe(790 + losses);
  expect((await planet("Luna")).population).toBe(1000);
  for (const viewer of ["Orion", "Aster"]) {
    const battle = await reports(viewer, "combat");
    expect(battle).toHaveLength(1);
    expect(battle[0]).toMatchObject({
      isAttacker: viewer === "Aster",
      attackerWon: true,
      attackerShipsAfter: estimate.attackerRemaining,
      lootedResources: estimate.loot,
      defenseLevel: 3,
      shieldLevel: 20,
    });
  }
  expect(total(await stock("Luna"))).toBe(1800);
  await arrive(id, "returnArrivalTime");
  await jobService.processFleetMovements();
  expect(await inventory("Helios", "FIGHTER")).toBe(200 - losses);
  expect(total(await stock("Luna")) + total(await stock("Helios"))).toBe(18000);
  await b.goto("/messages");
  await b
    .getByText(/Planet raided/)
    .first()
    .waitFor();
  await fits(b);
});

for (const relief of [true, false])
  it(
    relief
      ? "breaks a siege from the defender's second planet"
      : "captures a planet and returns surviving escorts to their own housing",
    async () => {
      await colony("Helios", "Aster", 10, { COLONY_SHIP: 1, FIGHTER: 150 });
      await colony("Luna", "Orion", 22, {}, { PLANETARY_DEFENSE: 1 });
      await colony("Port", "Orion", 25, { FIGHTER: 60 });
      const a = await player("Aster"),
        b = await player("Orion", 390);
      const start = new Date();
      // One siege starts two minutes before dusk, the other at noon.
      start.setUTCHours(relief ? 45 : 36, relief ? 43 : 0, 0, 0);
      await advance(start);
      await pendingTarget(a, "/fleet?targetX=22&targetY=10&action=CONQUER", async () => {
        expect(await a.getByLabel("Colony Ship quantity", { exact: true }).isDisabled()).toBe(true);
        expect(await button(a, "Dispatch").isDisabled()).toBe(true);
      });
      await a.getByLabel("Colony Ship quantity", { exact: true }).fill("1");
      expect(await button(a, "Dispatch").isDisabled()).toBe(true);
      await a.getByLabel("Fighter quantity", { exact: true }).fill("130");
      await button(a, "Set unknowns to zero").click();
      await a.getByText(/Capture in/).waitFor();
      const id = await launch(a);
      await b.goto("/dashboard");
      await b
        .getByText(/Invasion inbound/)
        .first()
        .waitFor();
      await arrive(id);
      expect((await movement(id)).status).toBe("HOLDING");
      expect(await inventory("Helios", "COLONY_SHIP")).toBe(0);
      await b.reload();
      await b
        .getByRole("link", { name: /View siege/ })
        .first()
        .click();
      await b.getByText(/After next volley · ~128 strength/).waitFor();
      await fits(b);
      const tick = async () => {
        const siege = await prisma.conquest.findFirstOrThrow({ where: { isActive: true } });
        if (relief) {
          const dusk = new Date(siege.lastTickAt);
          dusk.setUTCHours(22, 0, 0, 0);
          await advance(dusk);
          await b.reload();
          await b.getByText("Night pause", { exact: true }).waitFor();
          await b.getByText("Paused", { exact: true }).waitFor();
          await fits(b);
        }
        await advance(new Date(+siege.lastTickAt + 300000 + (relief ? 36000000 : 0)));
        await jobService.processConquestTicks();
      };
      await tick();
      expect((await prisma.conquest.findFirstOrThrow()).losses).toBe(2);
      if (relief) {
        await b.getByRole("link", { name: "Break siege" }).click();
        await b.getByLabel("Fighter quantity", { exact: true }).fill("60");
        await b.getByText("Est. Victory").waitFor();
        const support = await launch(b);
        await arrive(support);
        expect((await planet("Luna")).ownerId).toBe("Orion");
        await arrive(support, "returnArrivalTime");
        expect((await inventory("Port", "FIGHTER")) + (await planet("Port")).population).toBe(1000);
        expect(await inventory("Helios", "FIGHTER")).toBe(20);
        expect((await planet("Helios")).population).toBe(980);
      } else {
        for (let i = 1; i < 6; i++) await tick();
        expect((await planet("Luna")).ownerId).toBe("Aster");
        await arrive(id, "returnArrivalTime");
        expect(await inventory("Helios", "FIGHTER")).toBe(138);
        expect((await planet("Helios")).population).toBe(862);
      }
      expect(await inventory("Luna", "FIGHTER")).toBe(0);
      expect(await prisma.conquest.count({ where: { isActive: true } })).toBe(0);
    },
  );

it("retains a renamed active planet on reload and charges only that planet at 320px", async () => {
  await colony("Helios", "Aster", 10);
  await colony("Luna", "Aster", 22);
  const page = await player("Aster", 320);
  await page.goto("/dashboard");
  const picker = page.getByLabel("Active planet", { exact: true });
  const first = await picker.inputValue();
  const next = first === "Helios" ? "Luna" : "Helios";
  await picker.selectOption(next);
  await button(page, "Rename " + next).click();
  const name = page.getByLabel("Planet name", { exact: true });
  await name.fill("No Spaces");
  expect(await button(page, "Save name").isDisabled()).toBe(true);
  await name.fill("Frontier42");
  await submit(page, "users/rename", () => button(page, "Save name").click());
  await page.getByRole("heading", { name: "Frontier42" }).waitFor();
  await fits(page);
  await page.reload();
  await page.getByRole("heading", { name: "Frontier42" }).waitFor();
  expect(await picker.inputValue()).toBe(next);
  await page.goto("/buildings");
  await submit(page, "buildings/queue", () =>
    button(page.locator("#TITANIUM_MINE"), "Build").click(),
  );
  expect((await prisma.buildingQueue.findFirstOrThrow()).planetId).toBe(next);
  expect(total(await stock(first))).toBe(9000);
  expect(total(await stock(next))).toBeLessThan(9000);
});

it("quotes a partial market purchase on mobile and shows the remaining offer to its seller", async () => {
  await colony("Helios", "Aster", 10, {}, { TRADING_HUB: 1 });
  await colony("Luna", "Orion", 22, {}, { TRADING_HUB: 1 });
  const maker = await player("Aster", 1366);
  const buyer = await player("Orion", 390);
  const market = "/trading?tab=market";
  await maker.goto(market);
  await button(maker, "New offer").click();
  await maker.getByLabel("I give", { exact: true }).selectOption("isotope");
  await maker.getByLabel("I want", { exact: true }).selectOption("titanium");
  await maker.getByLabel("Amount to give").fill("2000");
  expect(await maker.getByLabel("Amount to receive").inputValue()).toBe("5000");
  await button(maker, "10% cheaper").click();
  expect(await maker.getByLabel("Amount to receive").inputValue()).toBe("4500");
  await button(maker, "Standard price").click();
  await fits(maker);
  await submit(maker, "trading/freight/market/post", () => button(maker, "Post offer").click());
  await prisma.spaceObject.update({ where: { id: "Helios" }, data: { titanium: 10000 } });
  await maker.reload();
  await maker.getByRole("button", { name: /Storage overflow risk.*5.000 titanium/ }).hover();
  await maker
    .getByRole("tooltip")
    .getByText(/If sold in full/)
    .waitFor();
  await prisma.spaceObject.update({ where: { id: "Luna" }, data: { isotope: 9900 } });
  await buyer.goto(market);
  await buyer.getByText("1.100 Isotope may be lost on arrival").waitFor();
  await button(buyer, "Give 3.000 Titanium").waitFor();
  await button(buyer, "Change amount").click();
  await button(buyer, "50%").click();
  await button(buyer, "Give 1.500 Titanium").waitFor();
  await fits(buyer);
  await submit(buyer, "trading/freight/market/accept", () =>
    button(buyer, "Give 1.500 Titanium").click(),
  );
  await buyer.getByRole("button", { name: /Storage overflow risk.*500 isotope/ }).tap();
  await buyer
    .getByRole("tooltip")
    .getByText(/Estimated loss/)
    .waitFor();
  await fits(buyer);
  await maker.reload();
  await maker.getByText("600 of 2.000 Isotope sold").waitFor();
  await maker.getByRole("button", { name: /Storage overflow risk.*1.500 titanium/ }).waitFor();
  await fits(maker);
  await submit(maker, "trading/freight/market/cancel", () => button(maker, "Withdraw").click());
  expect((await stock("Helios")).isotope).toBe(2400);
  expect((await stock("Luna")).titanium).toBe(1500);
});

it("warns about a returning fleet on mobile without opening the mission", async () => {
  await colony("Helios", "Aster", 10);
  const now = Date.now();
  await prisma.fleetMovement.create({
    data: {
      userId: "Aster",
      originId: "Helios",
      missionType: "MINE",
      status: "RETURNING",
      targetX: 14,
      targetY: 7,
      arrivalTime: new Date(now - 30000),
      startTime: new Date(now - 60000),
      departedAt: new Date(now - 2000),
      returnArrivalTime: new Date(now + 120000),
      ships: { create: { type: "MINER", count: 50 } },
      resources: { create: { type: "TITANIUM", amount: 8000 } },
    },
  });
  const page = await player("Aster", 390);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /Storage overflow risk.*1.000 titanium/ }).tap();
  await page
    .getByRole("tooltip")
    .getByText(/Estimated loss/)
    .waitFor();
  expect(page.url()).toContain("/dashboard");
  await fits(page);
  await page.keyboard.press("Escape");
  await page.getByRole("tooltip").waitFor({ state: "hidden" });
});
