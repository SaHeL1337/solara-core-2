import { fleetService } from "../../modules/fleet/fleet.service";
import { advanceMining } from "../../modules/mining/mining.service";
import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { player, button, fits } from "./game";
import { colony, launch, movement } from "./universe";
import { refreshHighscores } from "../../modules/statistics/highscores";
import { outpost } from "../../modules/frontier/pirates";

it("keeps the selected commander’s public standing beside scan controls on desktop and phone", async () => {
  const name = "WWWWWWWWWWWWWWWW";
  await colony("Helios", "Aster", 10, { SCANNER: 10 });
  await colony("Orion", name, 19);
  await colony("Far", name, 90);
  await colony("Empty", "SYSTEM", 22);
  await refreshHighscores();
  await prisma.highscore.updateMany({
    where: { userId: name },
    data: { units: 8_000_000_000_000_000n },
  });
  await colony("New", "Beryl", 16);
  const page = await player("Aster");
  const panel = page.getByRole("region", { name: "Map details" });
  const standing = panel.locator(".commander-standing");
  await page.goto("/map?x=19&y=10&intel=Orion");
  await panel.getByText("No scan report").waitFor();
  await button(panel, "Scan (basic)").waitFor();
  expect(await panel.innerText()).not.toContain("Scan first");
  expect(await panel.innerText()).not.toContain("From Helios");
  expect(await standing.innerText()).toContain("2 planets · Rank #1");
  expect(await standing.innerText()).toContain("8.000.000.000.000.000 points");
  const pointsFit = () => standing.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
  expect(await pointsFit()).toBe(true);
  await page.setViewportSize({ width: 320, height: 760 });
  await button(panel, "Scan (advanced)").click();
  await launch(page, "Dispatch probes");
  await panel.getByText(/(Inbound|Scanning) · /).waitFor();
  await panel.getByRole("link", { name: /View WWWW/ }).waitFor();
  expect(await pointsFit()).toBe(false);
  expect(
    await panel.locator(".selection-body").evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await fits(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  const select = (name: RegExp) =>
    page.locator(".sector-marker").filter({ has: page.getByAltText(name) }).click();
  await select(/^New ·/);
  expect(await standing.innerText()).toBe("1 planet · Unranked");
  await select(/^Empty ·/);
  await panel.getByText("Uninhabited").waitFor();
  expect(await standing.count()).toBe(0);
});

it("explains timing and inventory limits, and launches the displayed raid from the map", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 6, SCANNER: 5, MINER: 5 });
  await colony("Orion", "Beryl", 19, { MINER: 5 });
  for (const [id, x, seconds] of [
    ["far", 28, 120],
    ["near", 16, 3600],
  ] as const) {
    await prisma.spaceObject.create({
      data: {
        ...outpost("camp"),
        id,
        type: "SITE",
        x,
        y: 17,
        siteEnds: new Date(Date.now() + seconds * 1000),
      },
    });
  }
  await prisma.spaceObject.create({
    data: {
      id: "ore",
      type: "ASTEROID",
      x: 22,
      y: 7,
      name: "Metallic Asteroid",
      titanium: 3000,
      silicate: 0,
      isotope: 0,
      asteroid: { create: { composition: "Metallic", rarity: 2, initial: 3000, reserve: 100 } },
    },
  });
  await prisma.spaceObject.create({
    data: { id: "rift", type: "WORMHOLE", name: "Rift", x: 35, y: 20, wormhole: { create: {} } },
  });
  const page = await player("Aster", 1440);
  const panel = page.getByRole("region", { name: "Map details" });
  const checkPanel = async () => {
    await fits(page);
    expect(
      await panel.locator(".selection-body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
  };
  await page.goto("/map?x=28&y=17&intel=far");
  await panel.getByText(/Too late ·/).waitFor();
  expect(await button(panel, "Too late").isDisabled()).toBe(true);
  await page
    .locator(".position-readout")
    .getByText(/6 fighters/)
    .waitFor();
  await checkPanel();
  await button(page, "Plan raid").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/Too late ·/).waitFor();
  expect(await button(dialog, "Too late").isDisabled()).toBe(true);
  await page.goto("/map?x=22&y=7&field=ore");
  await panel.getByText("~2.300 ore left").waitFor();
  await button(panel, "Send 5 miners").waitFor();
  expect(await button(panel, "Plan fleet").count()).toBe(0);
  expect(await panel.getByRole("link", { name: /Field details/ }).count()).toBe(1);
  await checkPanel();
  await page.setViewportSize({ width: 320, height: 760 });
  await checkPanel();
  await panel.getByText("Adjust mining fleet").click();
  await panel.getByLabel("Mining ship count").fill("2");
  await button(panel, "Send 2 miners").waitFor();
  await button(panel, "Auto").click();
  await button(panel, "Send 5 miners").waitFor();
  const rival = await fleetService.dispatchFleet("Beryl", "Orion", "ore", "MINE", { MINER: 5 });
  await page.reload();
  await panel.getByText("Free · No miners on site").waitFor();
  expect(await panel.getByText(/Contested/).count()).toBe(0);
  await prisma.fleetMovement.update({
    where: { id: rival.id }, data: { arrivalTime: new Date() },
  });
  await advanceMining();
  await page.reload();
  await panel.getByText("Contested · 1 commander").waitFor();
  await panel.getByText(/Haul ~/).waitFor();
  await page.goto("/map?x=19&y=10&intel=Orion");
  await button(page, "Scan (advanced)").click();
  await dialog.getByText(/Recommended · 5 Standard probes/).waitFor();
  await dialog.getByText(/Adjust scan mode/).click();
  await dialog.getByRole("button", { name: /Deep/ }).click();
  await dialog.getByText(/Strongest per probe/).waitFor();
  await button(dialog, "Use recommendation").click();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/map?x=35&y=20");
  await page
    .locator(".sector-marker")
    .filter({ has: page.getByAltText(/Rift/) })
    .click();
  await button(page, "Join operation").click();
  await dialog.getByLabel("Fighter quantity", { exact: true }).waitFor();
  await dialog.getByText(/No solo recommendation/).waitFor();
  expect(await button(dialog, "Send warships").isDisabled()).toBe(true);
  await dialog.getByLabel("Fighter quantity", {exact:true}).fill("3");
  await dialog.getByText("Fleet destroyed").waitFor();
  await page.goto("/map?x=16&y=17&intel=near");
  await button(page, "Raid · 4 Fighters").waitFor();
  await checkPanel();
  const raid = await launch(page, "Raid · 4 Fighters");
  expect(await movement(raid)).toMatchObject({ missionType: "ATTACK", targetId: "near" });
  await page
    .locator(".position-readout")
    .getByText(/2 fighters/)
    .waitFor();
  await panel.getByText(/already on the way/).waitFor();
});

it("sends one recommended scan after dismissing an edited advanced order", async () => {
  await colony("Helios", "Aster", 10, { SCANNER: 10 });
  await colony("Luna", "Orion", 22);
  const a = await player("Aster");
  await a.goto("/map?x=22&y=10&intel=Luna");
  await a.evaluate(() => localStorage.setItem("scan-orders", JSON.stringify({ count: 1, mode: "QUICK" })));
  const panel = a.getByRole("region", { name: "Map details" });
  const basic = button(panel, "Scan (basic)");
  await basic.waitFor();
  const posts: unknown[] = [];
  a.on("request", r => {
    if (r.url().endsWith("/fleet/dispatch")) posts.push(r.postDataJSON());
  });
  await panel.locator("button:enabled").filter({ hasText: "Scan (advanced)" }).waitFor();
  await button(panel, "Scan (advanced)").press("Enter");
  const dialog = a.getByRole("dialog");
  await dialog.getByText("Recommended · 5 Standard probes").waitFor();
  await dialog.getByText("Adjust scan mode").click();
  await button(dialog, "Last order · 1 Quick").click();
  expect(await dialog.locator("#probe-count").inputValue()).toBe("1");
  await a.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  expect(posts).toHaveLength(0);
  await fits(a);
  await basic.dblclick();
  await panel.getByText(/Inbound ·/).waitFor();
  expect(posts).toEqual([{
    missionType: "SCAN", originId: "Helios", targetId: "Luna",
    ships: { SCANNER: 5 }, scanMode: "STANDARD",
  }]);
  expect(await prisma.fleetMovement.count()).toBe(1);
  await panel.getByText("Active fleets · 1").waitFor();
  expect(await basic.count()).toBe(0);
});

it("warns before a weak basic retry on mobile and respects protection and inventory", async () => {
  await colony("Helios", "Aster", 10, { SCANNER: 2 });
  await colony("Luna", "Orion", 22);
  await colony("New", "Vega", 25);
  await prisma.user.update({ where: { id: "Vega" }, data: { riftJoinedAt: new Date() } });
  await prisma.scanReport.create({ data: {
    userId: "Aster", planetId: "Luna",
    data: { ownerId: "Orion", resistance: "High", failed: true, retry: 5, mode: "QUICK" },
  } });
  const a = await player("Aster", 390);
  const panel = a.getByRole("region", { name: "Map details" });
  await a.goto("/map?x=25&y=10&intel=New");
  await panel.getByText(/Protected from scans/).waitFor();
  expect(await button(panel, "Scan (basic)").count()).toBe(0);
  await a.goto("/map?x=22&y=10&intel=Luna");
  await panel.getByText(/Interception likely/).waitFor();
  await button(panel, "Scan (advanced)").waitFor();
  await fits(a);
  await button(panel, "Scan (basic)").tap();
  await panel.getByText(/Inbound ·/).waitFor();
  expect(await prisma.fleetMovement.findMany({ include: { ships: true } })).toMatchObject([{
    missionType: "SCAN", originId: "Helios", targetId: "Luna", scanMode: "DEEP",
    ships: [{ type: "SCANNER", count: 2 }],
  }]);
  await colony("Other", "Pavo", 30);
  await a.goto("/map?x=30&y=10&intel=Other");
  await button(panel, "Build probes").waitFor();
});

it("blocks depleted-on-arrival mining from the map and manual planner", async () => {
  await colony("Helios", "Aster", 10, { MINER: 5, EXCAVATOR: 1 });
  await colony("Orion", "Beryl", 19, { MINER: 5 });
  await prisma.spaceObject.create({
    data: {
      id: "ore",
      type: "ASTEROID",
      x: 22,
      y: 10,
      name: "Metallic Asteroid",
      titanium: 200,
      silicate: 0,
      isotope: 0,
      asteroid: { create: { composition: "Metallic", rarity: 2, initial: 200, reserve: 20 } },
    },
  });
  const rival = await fleetService.dispatchFleet("Beryl", "Orion", "ore", "MINE", { MINER: 5 });
  await advanceMining(rival.arrivalTime);
  const page = await player("Aster");
  const reason = "Too late · Depleted before arrival";
  await page.goto("/map?x=22&y=10&field=ore");
  await page.getByText(reason).waitFor();
  expect(await button(page, "Too late").isDisabled()).toBe(true);
  await page.setViewportSize({ width: 320, height: 760 });
  await fits(page);
  await page.goto("/fleet?targetX=22&targetY=10");
  await page.getByLabel("Miner quantity", { exact: true }).fill("1");
  await page.getByText(reason).waitFor();
  expect(await button(page, "Too late").isDisabled()).toBe(true);
  expect(await prisma.fleetMovement.count({ where: { userId: "Aster" } })).toBe(0);
});

it("keeps mining commitments visible and makes reinforcement deliberate", async () => {
  await colony("Helios", "Aster", 10, { MINER: 12, EXCAVATOR: 1 });
  await colony("Orion", "Beryl", 21, { MINER: 2 });
  await prisma.spaceObject.create({
    data: {
      id: "ore",
      type: "ASTEROID",
      x: 16,
      y: 10,
      name: "Mixed Asteroid",
      titanium: 600,
      silicate: 400,
      isotope: 200,
      asteroid: { create: { composition: "Mixed", rarity: 2, initial: 1200, reserve: 120 } },
    },
  });
  const page = await player("Aster");
  const panel = page.getByRole("region", { name: "Map details" });
  const open = () => page.goto("/map?x=16&y=10&field=ore");
  const adjust = () => panel.getByText("Adjust mining fleet").click();
  await open();
  await button(panel, "Send 9 miners").waitFor();
  await panel.getByText("1.080 ore left").waitFor();
  await fits(page);
  await page.setViewportSize({ width: 320, height: 760 });
  await fits(page);
  await adjust();
  await panel.getByLabel("Mining ship", { exact: true }).selectOption("EXCAVATOR");
  await button(panel, "Send 1 excavator").waitFor();
  await panel.getByLabel("Mining ship", { exact: true }).selectOption("MINER");
  await button(panel, "25%").click();
  await button(panel, "Send 3 miners").waitFor();
  await button(panel, "Auto").click();
  // A dropped request leaves the panel open for retry.
  await page.route("**/api/fleet/dispatch", (route) => route.abort(), { times: 1 });
  await button(panel, "Send 9 miners").click();
  await page.getByText(/Connection lost/).waitFor();
  await button(panel, "Send 9 miners").waitFor();
  const id = await launch(page, "Send 9 miners");
  await panel.waitFor({ state: "hidden" });
  expect(await prisma.fleetMovement.count()).toBe(1);
  await open();
  await panel.getByText("Your miners inbound").waitFor();
  expect(await panel.getByRole("button", { name: /Send/ }).count()).toBe(0);
  await adjust();
  await panel.getByText("Faster collection · no extra ore").waitFor();
  await panel.getByLabel("Mining ship count").fill("1");
  const second = await launch(page, "Send more · 1 miner");
  await panel.waitFor({ state: "hidden" });
  expect((await movement(second)).cargoLimit).toBe(120);
  await prisma.fleetMovement.update({
    where: { id }, data: { arrivalTime: new Date(Date.now() - 30000) },
  });
  await advanceMining();
  await open();
  await button(panel, "Recall").waitFor();
  await panel.getByText("Your miners inbound").waitFor();
  await fits(page);
  const rival = await fleetService.dispatchFleet("Beryl", "Orion", "ore", "MINE", { MINER: 2 });
  await prisma.fleetMovement.update({
    where: { id: rival.id }, data: { arrivalTime: new Date() },
  });
  await advanceMining();
  await open();
  await panel.getByText("Contested · 2 commanders").waitFor();
  await panel.getByText("Your miners inbound").waitFor();
  await adjust();
  expect(await panel.getByText(/no extra ore/).count()).toBe(0);
  await button(panel, "Recall").click();
  await panel.getByText(/ore returning/).waitFor();
  expect(await panel.isVisible()).toBe(true);
});

it("a pending mining order cannot double-launch or dismiss a different field", async () => {
  await colony("Helios", "Aster", 10, { MINER: 2 });
  for (const [id, x, composition] of [["first", 16, "Mixed"], ["other", 12, "Metallic"]] as const) {
    await prisma.spaceObject.create({
      data: {
        id, x, y: 10, type: "ASTEROID", name: composition,
        titanium: 240, silicate: 0, isotope: 0,
        asteroid: { create: { composition, rarity: 1, initial: 240, reserve: 24 } },
      },
    });
  }
  const page = await player("Aster");
  const panel = page.getByRole("region", { name: "Map details" });
  await page.goto("/map?x=16&y=10&field=first");
  let release!: () => void;
  const gate = new Promise<void>((done) => { release = done; });
  await page.route("**/api/fleet/dispatch", async (route) => {
    await gate;
    await route.continue();
  });
  const result = page.waitForResponse("**/api/fleet/dispatch");
  try {
    await button(panel, "Send 2 miners").dblclick();
    expect(await button(panel, "Sending…").isDisabled()).toBe(true);
    await button(panel, "Close map details").click();
    await page.locator(".sector-marker").filter({ has: page.getByAltText(/Metallic.*ore/) }).click();
    await panel.getByText(/Uncommon · Metallic/).waitFor();
  } finally {
    release();
  }
  expect((await result).ok()).toBe(true);
  await panel.getByText("No mining ships at home").waitFor();
  await panel.getByText(/Uncommon · Metallic/).waitFor();
  expect(await prisma.fleetMovement.count()).toBe(1);
});
