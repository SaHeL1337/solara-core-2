import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { player, button, fits, advance, arrive } from "./game";
import { colony, launch } from "./universe";
import { advanceRifts } from "../../modules/rifts/events";
import { minute } from "../../modules/rifts/rules";

it("dispatches the displayed escort and replays its battle after closure", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 25, SENTINEL: 20 });
  await prisma.spaceObject.create({
    data: {
      id: "rift",
      type: "WORMHOLE",
      name: "Caldera Wormhole",
      x: 20,
      y: 10,
      wormhole: { create: { nextWaveAt: new Date(Date.now() + 86400000) } },
    },
  });
  const page = await player("Aster", 1440);
  await page.goto("/wiki/wormholes#rewards");
  await page.getByRole("heading", { name: "Rifts", exact: true }).waitFor();
  await page.locator("#rewards").waitFor();
  await page.goto("/map?x=20&y=10");
  await page.locator(".sector-marker").filter({ has: page.getByAltText(/Caldera Rift/) }).click();
  const panel = page.getByRole("region", { name: "Map details" });
  await panel.getByRole("link", { name: "Wiki · Rifts" }).waitFor();
  await button(panel, "Details").click();
  await page.waitForURL("**/wormholes?event=rift");
  await page.getByLabel("Sort rifts").waitFor();
  await page.getByText("Counterattack at 50%").waitFor();
  await fits(page);
  await button(page, "Join operation").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/Est. reward/).waitFor();
  const proposal = await dialog.locator(".rift-plan strong").innerText();
  const id = await launch(page, "Send warships");
  const fleet = await prisma.fleetMovement.findUniqueOrThrow({
    where: { id },
    include: { ships: true },
  });
  for (const s of fleet.ships)
    expect(proposal).toContain(String(s.count) + " " + s.type[0] + s.type.slice(1).toLowerCase());
  await arrive(id);
  await advance(new Date(Date.now() + minute));
  await advanceRifts();
  await page.reload();
  await page.getByText("Allied fleet").waitFor();
  await fits(page);
  await page.setViewportSize({ width: 320, height: 780 });
  await fits(page);
  expect(
    await page.locator(".rift-body").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await advance(new Date(Date.now() + 3 * 3600000));
  await advanceRifts();
  await page.reload();
  await page.getByText(/Caldera Rift · Sealed/).waitFor();
  await button(page, "Report").click();
  await page
    .getByText(/Wave repelled/)
    .first()
    .waitFor();
  await fits(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await button(page, "Replay").click();
  await page.locator(".rb-beam").first().waitFor({ state: "attached" });
  await page.setViewportSize({ width: 1440, height: 940 });
});

it("breaks an enemy garrison and survives the remaining waves on mobile", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 100, SENTINEL: 300 });
  await prisma.spaceObject.create({
    data: {
      id: "breach",
      type: "WORMHOLE",
      name: "Vesper Rift",
      x: 20,
      y: 10,
      wormhole: {
        create: {
          startTier: 3,
          threatLevel: 3,
          seal: 0.25,
          garrison: { FIGHTER: 6, BATTLESHIP: 1 },
          nextWaveAt: new Date(Date.now() + 120 * minute),
        },
      },
    },
  });
  const page = await player("Aster", 390);
  await page.goto("/wormholes?event=breach");
  await page.getByText("Sealing halted · Enemy garrison").waitFor();
  await fits(page);
  await page.getByText(/Counterattack schedule/).click();
  await page.getByText("75%", { exact: true }).waitFor();
  await fits(page);
  await button(page, "Clear garrison").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText(/across 3 fights/).waitFor();
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const id = await launch(page, "Send warships");
  await arrive(id);
  await advance(new Date(Date.now() + 8 * 3600000));
  await advanceRifts();
  const end = await prisma.wormhole.findUniqueOrThrow({ where: { id: "breach" } });
  expect(end.isClosed).toBe(true);
  expect(end.battles).toMatchObject([
    { assault: true, won: true },
    { mark: 0.5, won: true },
    { mark: 0.75, won: true },
  ]);
  await page.reload();
  await page.getByText(/Garrison cleared/).first().waitFor();
  await fits(page);
});
