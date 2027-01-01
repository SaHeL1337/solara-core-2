import game from "../../config/game.json";
import { it, expect, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { player, button, fits } from "./game";
import { colony, launch, movement } from "./universe";
import { outpost } from "../../modules/frontier/pirates";
import { resolveSite } from "../../modules/frontier/sites";
it("shows protection and the pressure on human targets to the bot administrator", async () => {
  vi.stubEnv("SOLARA_BOTS", "1");
  game.gameAdmins.push("Aster");
  try {
    await colony("Helios", "Aster", 10);
    await colony("Luna", "Orion", 15);
    await prisma.user.update({ where: { id: "Orion" }, data: { isNpc: true } });
    await prisma.botPilot.create({
      data: { id: "Orion", style: "Miner", routine: "Regular", memory: { skill: "Competitive" } },
    });
    await prisma.botEntry.create({
      data: {
        id: "Orion/1",
        pilot: "Orion",
        kind: "Mining",
        message: "Load available ore",
        details: {
          evidence: {
            name: "Luna",
            x: 15,
            y: 10,
            titanium: 1,
            silicate: 2,
            isotope: 3,
            flux: 0,
            ships: { MINER: 5 },
            fields: [],
            strategy: {
              skill: "Competitive",
              strategy: "Industrialist",
              reserve: 25,
              trips: 4,
              utilization: 75,
              yieldPct: 92,
              unmet: 600,
              profit: 20,
              raids: 2,
              losses: 100,
              fighters: 7,
              guards: 4,
              miningGrowth: 5,
            },
          },
        },
      },
    });
    await prisma.fleetMovement.create({
      data: {
        userId: "Orion",
        targetOwner: "Aster",
        missionType: "ATTACK",
        arrivalTime: new Date(),
        status: "COMPLETED",
      },
    });
    const page = await player("Aster", 390);
    await page.goto("/admin/bots");
    await page.getByText("0 of 2 commanders protected").waitFor();
    await page.getByText("Bots → humans").waitFor();
    await page.getByLabel("Find commander").fill("Competitive");
    await page.getByText(/Industrialist · Competitive skill · Regular visits/).waitFor();
    await page.locator("summary").filter({ hasText: "Load available ore" }).click();
    await page.getByText(/92% delivered across 4 returns/).waitFor();
    await page.getByText(/1 target · Up to 1 combat fleet/).waitFor();
    await fits(page);
    await page.setViewportSize({ width: 1366, height: 900 });
    await fits(page);
  } finally {
    game.gameAdmins.pop();
    vi.unstubAllEnvs();
  }
});

it("surveys an unknown signal on mobile and plans a pirate raid from the map", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 12, SCANNER: 3 });
  await prisma.researchedNode.create({ data: { userId: "Aster", nodeId: "PROSPECTING" } });
  const siteEnds = new Date(Date.now() + 3600000);
  await prisma.spaceObject.createMany({
    data: [
      ...[1, 2].map((n) => ({
        type: "SITE" as const,
        siteKind: "SIGNAL",
        siteEnds,
        id: "other" + n,
        x: 22 + n * 6,
        y: 10,
        name: "Unknown signal",
      })),
      {
        type: "SITE",
        siteKind: "SIGNAL",
        siteEnds,
        id: "signal",
        x: 22,
        y: 10,
        name: "Unknown signal",
      },
      {
        type: "SITE",
        ...outpost("camp"),
        siteEnds,
        id: "camp",
        x: 15,
        y: 16,
      },
    ],
  });
  const page = await player("Aster", 390);
  await page.goto("/map?x=22&y=10&intel=signal");
  await button(page, "Survey · 1 Scanner").waitFor();
  await fits(page);
  expect(await page.getByText(/survey slots free/).count()).toBe(0);
  const survey = await launch(page, "Survey · 1 Scanner");
  expect(await movement(survey)).toMatchObject({ missionType: "EXPLORE", targetId: "signal" });
  await page.goto("/map?x=28&y=10&intel=other1");
  await button(page, "Survey · 1 Scanner").waitFor();
  await launch(page, "Survey · 1 Scanner");
  await page.goto("/map?x=34&y=10&intel=other2");
  await page.getByText(/Analysis in progress · Next in/).waitFor();
  expect(await button(page, "Survey busy").isDisabled()).toBe(true);
  await fits(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/map?x=15&y=16&intel=camp");
  await button(page, "Plan raid").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Fighter", { exact: true }).first().waitFor();
  await fits(page);
  await dialog.getByRole("button", { name: "Use 4 Fighters for full loot" }).click();
  await dialog.getByText("Est. profit").waitFor();
  await dialog.getByText(/Cargo includes 100 salvaged/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await dialog.locator('input[type="number"]').first().fill("8");
  await dialog.getByText(/Cargo includes 188 salvaged/).waitFor();
  const raid = await launch(page);
  expect(await movement(raid)).toMatchObject({ missionType: "ATTACK", targetId: "camp" });
  const f = await prisma.fleetMovement.update({
    where: { id: raid },
    data: { arrivalTime: new Date(), status: "RETURNING" },
    include: { ships: true },
  });
  const rolls = [0.8, 0.1, 0.7];
  await prisma.$transaction((tx) => resolveSite(tx, f, () => rolls.shift() ?? 1));
  await page.goto("/messages");
  await page.getByRole("button", { name: /Pirates defeated · New lead/ }).click();
  await page.getByText("Salvage aboard").waitFor();
  await fits(page);
  await page.getByRole("link", { name: /Pirate hideout/ }).click();
  await page.getByText(/Your lead · public in/).waitFor();
  await page.getByText("7 Fighters for full loot").waitFor();
  await fits(page);
});

it("forecasts the reinforced fleet on mobile and compares regions in the admin lab", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 200 });
  await prisma.spaceObject.create({
    data: {
      ...outpost("base"),
      id: "rising",
      x: 21,
      y: 10,
      type: "SITE",
      regionStage: 3,
      siteEnds: new Date(Date.now() + 3600000),
      reinforceAt: new Date(Date.now() + 90000),
    },
  });
  const page = await player("Aster", 390);
  await page.goto("/map?x=21&y=10&intel=rising");
  await page.getByText("160 Fighters for full loot").waitFor();
  await page.getByText(/Showing reinforced fleet/).waitFor();
  await fits(page);
  await button(page, "Plan raid").click();
  await button(page, "Use 160 Fighters for full loot").click();
  await page
    .getByRole("dialog")
    .getByText(/At arrival · Pirate station/)
    .waitFor();
  await page.getByRole("dialog").getByText("Est. profit").waitFor();
  await fits(page);
  const id = await launch(page);
  expect(await movement(id)).toMatchObject({ encounter: "PIRATE", encounterStage: 3 });
  await prisma.spaceObject.create({
    data: {
      id: "sol",
      type: "STAR",
      x: 15,
      y: 7,
      name: "Sol",
      primaryOf: { create: { stellarClass: "YELLOW_DWARF", development: 23.45 } },
    },
  });
  game.gameAdmins.push("Aster");
  try {
    await page.goto("/admin/balance");
    await page.getByText(/Live universe · Regional activity/).click();
    await page.getByText("Public targets now").waitFor();
    await button(page, "Run comparison").first().waitFor();
    await page.locator(".lab-run").first().getByLabel("Region").selectOption("4");
    await page.locator(".lab-run").first().getByLabel("Local rivals").selectOption("3");
    await button(page, "Run comparison").first().click();
    await button(page, "Economy").click();
    await page.getByText("Active income share").waitFor({ timeout: 15000 });
    await fits(page);
    await page.getByRole("link", { name: /Sol · 23.45/ }).click();
    await page
      .locator(".sector-marker")
      .filter({ has: page.locator(".YELLOW_DWARF") })
      .click();
    await page.locator(".star-region").getByText("Prosperous").waitFor();
    await fits(page);
    await page.locator(".star-region a").click();
    await page.getByRole("heading", { name: "Regional development" }).waitFor();
  } finally {
    game.gameAdmins.pop();
  }
});
