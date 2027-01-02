import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { player, button, fits } from "./game";
import { colony, launch, movement } from "./universe";
import { resolveSite } from "../../modules/frontier/sites";
import { fleetService } from "../../modules/fleet/fleet.service";
import { resolveExpedition } from "../../modules/frontier/voyages";
import { jobService } from "../../modules/jobs/job.service";

it("launches one Scanner from the map, shows a busy flight and reports the return", async () => {
  await colony("Helios", "Aster", 10, { SCANNER: 3, FIGHTER: 3, MINER: 5 });
  await prisma.spaceObject.create({
    data: { id: "hole", name: "Black hole", x: 22, y: 10, type: "BLACK_HOLE" },
  });
  const page = await player("Aster", 390);
  await page.goto("/map?x=22&y=10&intel=hole");
  await button(page, "Launch recon").waitFor();
  await page.getByText(/19m 0s round trip/).waitFor();
  expect(await button(page, "Launch deep dive").count()).toBe(0);
  await fits(page);
  const id = await launch(page, "Launch recon");
  const a = await prisma.fleetMovement.findUniqueOrThrow({
    where: { id },
    include: { ships: true },
  });
  expect(a.ships).toMatchObject([{ type: "SCANNER", count: 1 }]);
  await page.goto("/fleet?targetX=22&targetY=10");
  await page.getByText(/Next launch in/).waitFor();
  await prisma.$transaction((tx) => resolveExpedition(tx, a, () => 0));
  await prisma.fleetMovement.update({ where: { id }, data: { returnArrivalTime: new Date(0) } });
  await jobService.processFleetMovements();
  await page.goto("/messages");
  await page.getByRole("button", { name: /Expedition · Ancient vault/ }).click();
  await page.getByText(/Personal best/).waitFor();
  await fits(page);
  await page.goto("/profile");
  await page.getByText("Planets taken", { exact: true }).waitFor();
  expect(await page.getByText(/Expeditions ·|Best haul/).count()).toBe(0);
  await fits(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const report = await prisma.chronicle.findFirstOrThrow();
  await prisma.chronicle.update({ where: { id: report.id }, data: { publish: new Date() } });
  await page.goto("/chronicle/" + report.id);
  await page.getByText("Flux recovered", { exact: true }).waitFor();
  await fits(page);
  await prisma.researchedNode.createMany({
    data: ["PROSPECTING", "DEEP_MINING"].map((nodeId) => ({ userId: "Aster", nodeId })),
  });
  await page.goto("/map?x=22&y=10&intel=hole");
  await page.getByRole("button", { name: /Deep dive/ }).click();
  await page.getByText("Adjust fleet").click();
  await page.getByLabel("Miner", { exact: true }).fill("2");
  await fits(page);
  const deep = await launch(page, "Launch deep dive");
  expect((await movement(deep)).expeditionSeconds).toBe(7200);
  expect(
    (await prisma.fleetShip.findFirstOrThrow({ where: { fleetMovementId: deep, type: "MINER" } }))
      .count,
  ).toBe(2);
});
it("offers live discoveries in the dashboard and dispatches miners from a survey report", async () => {
  await colony("Helios", "Aster", 10, { SCANNER: 1, MINER: 5 });
  await prisma.researchedNode.create({ data: { userId: "Aster", nodeId: "PROSPECTING" } });
  await prisma.spaceObject.create({
    data: {
      id: "site",
      name: "Unknown signal",
      x: 16,
      y: 10,
      type: "SITE",
      siteKind: "SIGNAL",
      siteEnds: new Date(Date.now() + 3600000),
    },
  });
  const f = await fleetService.dispatchFleet("Aster", "Helios", "site", "EXPLORE", { SCANNER: 1 });
  await prisma.$transaction((tx) => resolveSite(tx, f, () => 0.9));
  const page = await player("Aster", 390);
  await page.goto("/dashboard");
  await button(page, "Send 5 Miners").waitFor();
  await fits(page);
  await page.goto("/messages");
  await page.getByRole("button", { name: /Discovered · Rich deposit/ }).click();
  const id = await launch(page, "Send 5 Miners");
  expect(await movement(id)).toMatchObject({
    missionType: "MINE",
    targetId: "site",
    originId: "Helios",
  });
  await page.getByText("Fleet dispatched", { exact: true }).waitFor();
  await page.goto("/dashboard");
  await page
    .getByText(/Rich deposit/)
    .first()
    .waitFor();
  expect(await page.getByRole("heading", { name: /Discoveries/ }).count()).toBe(0);
  await fits(page);
});
