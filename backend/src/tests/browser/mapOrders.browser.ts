import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { player, button, fits } from "./game";
import { colony, launch, movement } from "./universe";
import { outpost } from "../../modules/frontier/pirates";

it("explains timing and inventory limits, and launches the displayed raid from the map", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 6, SCANNER: 5, MINER: 5 });
  await colony("Orion", "Beryl", 19);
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
  await panel.getByText(/5 of 25 Miners available .* ore left/).waitFor();
  await checkPanel();
  await page.setViewportSize({ width: 320, height: 760 });
  await checkPanel();
  await panel.getByText("Adjust mining fleet").click();
  await panel.getByLabel("Mining ship count").fill("2");
  await button(panel, "Mine (2)").waitFor();
  await button(panel, "Plan fleet").click();
  await dialog.getByLabel("Miner quantity", { exact: true }).waitFor();
  expect(await dialog.getByLabel("Miner quantity", { exact: true }).inputValue()).toBe("2");
  await button(dialog, "Close mission").click();
  await page.route("**/api/map/objects/ore/resources", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.data.field.demand = [{ rate: 120, room: 500, start: Date.now() }];
    await route.fulfill({ json });
  });
  await page.reload();
  await panel.getByText("Contested").waitFor();
  await panel.getByText(/Other fleets are mining or inbound/).waitFor();
  await page.goto("/map?x=19&y=10&intel=Orion");
  await button(page, "Scan").click();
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
