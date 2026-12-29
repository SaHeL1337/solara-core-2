import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { player, button, fits } from "./game";
import { colony, launch, movement } from "./universe";
it("surveys an unknown signal on mobile and plans a pirate raid from the map", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 12, SCANNER: 1 });
  await prisma.researchedNode.create({ data: { userId: "Aster", nodeId: "PROSPECTING" } });
  const siteEnds = new Date(Date.now() + 3600000);
  await prisma.spaceObject.createMany({
    data: [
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
        siteKind: "PIRATE",
        siteEnds,
        id: "camp",
        x: 15,
        y: 16,
        name: "Pirate camp",
        fighters: 1,
      },
    ],
  });
  const page = await player("Aster", 390);
  await page.goto("/map?x=22&y=10&intel=signal");
  await button(page, "Survey · 1 Scanner").waitFor();
  await fits(page);
  const survey = await launch(page, "Survey · 1 Scanner");
  expect(await movement(survey)).toMatchObject({ missionType: "EXPLORE", targetId: "signal" });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/map?x=15&y=16&intel=camp");
  await button(page, "Plan raid").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Fighter", { exact: true }).first().waitFor();
  await fits(page);
  await dialog.locator('input[type="number"]').first().fill("8");
  await dialog.getByText("Your losses").waitFor();
  const raid = await launch(page);
  expect(await movement(raid)).toMatchObject({ missionType: "ATTACK", targetId: "camp" });
});
