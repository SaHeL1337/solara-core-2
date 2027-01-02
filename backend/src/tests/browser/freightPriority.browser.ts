import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { button, fits, player } from "./game";
import { colony } from "./universe";

it("explains the next priority shipment without dispatching from preview", async () => {
  await colony("Helios", "Aster", 10, {}, { TRADING_HUB: 1 });
  await colony("Luna", "Aster", 28, {}, { SHIPYARD: 1 });
  await prisma.researchedNode.createMany({ data: ["AUTO_FREIGHT", "AUTO_SHIPS", "PLANNING"]
    .map((nodeId) => ({ nodeId, userId: "Aster" })) });
  const plan = await prisma.planetTemplate.create({
    data: { userId: "Aster", buildings: [], ships: { FIGHTER: 2 }, name: "Defense" },
  });
  await prisma.planet.update({ where: { id: "Luna" },
    data: { freightRole: "receive", planId: plan.id, autoShips: true } });
  await prisma.spaceObject.update({ where: { id: "Luna" }, data: { titanium: 200 } });
  for (const width of [1366, 390]) {
    const page = await player("Aster", width);
    await page.goto("/trading?tab=transport&from=Helios&to=Luna");
    await button(page, "Configure").click();
    await page.getByText("Priority · Shipyard · Fighter ×2").waitFor();
    await page.getByText("200 titanium", { exact: true }).waitFor();
    await fits(page);
  }
  expect(await prisma.freight.count()).toBe(0);
});
