import { expect, it } from "vitest";
import { player, button, fits, submit } from "./game";
import { colony } from "./universe";
import { basicOutpostSteps } from "../../modules/templates/basicOutpost";
import { prisma } from "../../lib/prisma";

it("keeps locked management out of navigation and explains a direct link", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster");
  await page.goto("/templates/new");
  await page.getByText("View Construction Planning", { exact: false }).waitFor();
  expect(
    await page
      .getByRole("navigation", { name: "Game" })
      .getByRole("link", { name: /^(Empire|Templates|Tags)$/ })
      .count(),
  ).toBe(0);
  await page.goto("/buildings");
  await page.locator("#TITANIUM_MINE").waitFor();
  expect(await page.getByLabel("Colony template").count()).toBe(0);
  await fits(page);
});

it("follows a manual template on mobile and advances only when an upgrade is ordered", async () => {
  await colony("Helios", "Aster", 10);
  await prisma.researchedNode.createMany({
    data: ["PRODUCTION_1", "PLANNING"].map((nodeId) => ({ nodeId, userId: "Aster" })),
  });
  const page = await player("Aster", 360);
  await page.goto("/templates");
  await button(page, "Use on Helios").first().waitFor();
  await fits(page);
  await submit(page, "empire/manage", () => button(page, "Use on Helios").first().tap());
  await page.locator("#TITANIUM_MINE .plan-marker").waitFor();
  await fits(page);
  expect(await prisma.buildingQueue.count()).toBe(0);
  expect(await page.getByLabel("Colony template").inputValue()).toBe("predefined-basic-outpost");
  await submit(page, "buildings/queue", () =>
    button(page.locator("#TITANIUM_MINE"), "Build").tap(),
  );
  await page.locator("#SILICATE_MINE .plan-marker").waitFor();
  expect(await page.locator(".plan-marker").count()).toBe(1);
  await fits(page);
  await submit(page, "empire/manage", () =>
    page.getByLabel("Colony template").selectOption("predefined-industrial-core"),
  );
  await page.reload();
  await page.locator("#SILICATE_MINE .plan-marker").waitFor();
  expect(await page.getByLabel("Colony template").inputValue()).toBe("predefined-industrial-core");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.locator(".build-plan button").click();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("SILICATE_MINE");
  await page.goto("/planets");
  await page.getByText("Industrial Core", { exact: false }).first().waitFor();
  expect(await page.getByLabel("Automation on Helios").count()).toBe(0);
  await fits(page);
});

it("can customize and save a complete preset with the real starting workforce", async () => {
  await colony("Helios", "Aster", 10);
  await prisma.researchedNode.createMany({
    data: ["PRODUCTION_1", "PLANNING"].map((nodeId) => ({ nodeId, userId: "Aster" })),
  });
  const page = await player("Aster");
  await page.goto("/templates");
  await button(page, "Customize").first().waitFor();
  await fits(page);
  await button(page, "Customize").first().click();
  await page.locator('input[value="My Basic Outpost"]').waitFor();
  await page.getByText("Remaining Housing").waitFor();
  await submit(page, "templates", () => button(page, "Save Template").click());
  await page.getByText("My Basic Outpost", { exact: true }).waitFor();
  const copy = await prisma.planetTemplate.findFirstOrThrow({ where: { userId: "Aster" } });
  expect(copy.buildings).toEqual(basicOutpostSteps);
  expect(copy.ships).toEqual({ MINER: 5, FIGHTER: 2 });
});
