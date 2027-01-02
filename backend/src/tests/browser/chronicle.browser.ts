import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { fight, closure } from "../../modules/chronicle/archive";
import { resolveBattle } from "../../modules/combat/engine";
import { colony } from "./universe";
import { player, button, fits } from "./game";
import { waveIds } from "../../modules/fleet/waves";

it("opens synchronized campaigns from the dashboard, timeline and Hall of Fame on desktop and phone", async () => {
  await colony("Helios", "Aster", 10);
  await colony("Nox", "Orion", 18);
  const at = new Date(Date.now() - 3600000);
  const target = { id: "Nox", name: "Nox", x: 18, y: 10 };
  const a = [
    { type: "FIGHTER", count: 25 },
    { type: "BATTLESHIP", count: 3 },
  ];
  await prisma.$transaction(async (tx) => {
    for (const [i, id] of waveIds(3, true).entries()) {
      const b =
        i === 0
          ? [
              { type: "FIGHTER", count: 15 },
              { type: "SENTINEL", count: 4 },
            ]
          : [];
      await fight(
        tx,
        target,
        "Orion",
        { id, userId: "Aster", missionType: "ATTACK", originId: "origin" + i },
        a,
        b,
        resolveBattle(a, b, 0),
        { at, loot: { titanium: 3500, silicate: 800, isotope: 0 }, debris: 1500 },
      );
    }
    await closure(tx, { ...target, id: "rift", name: "Helix Rift" }, new Date(+at - 60000), at, 4, [
      { userId: "Orion", work: 0.75 },
      { userId: "Aster", work: 0.25 },
    ]);
  });
  const page = await player("Aster");
  await page.goto("/dashboard");
  await page.getByText("Universe activity").waitFor();
  await page.locator("main").getByRole("link", { name: "Chronicle", exact: true }).click();
  await page.getByText("3 waves · Raid successful").waitFor();
  await fits(page);

  await button(page, "Near me · 30 ly").click();
  await button(page, "Battles").click();
  await page.getByText("3 waves · Raid successful").click();
  await page.getByText("Battle of Nox").waitFor();
  await page.getByText(/Wave 2 · Sync 2\/3/).click();
  expect(await page.locator("details[open]").count()).toBe(1);
  await fits(page);

  await page.setViewportSize({ width: 360, height: 800 });
  await fits(page);
  await page.reload();
  await page.getByText("Battle of Nox").waitFor();
  await page.locator("main").getByRole("link", { name: "Chronicle", exact: true }).click();
  await page.getByRole("link", { name: "Hall of Fame", exact: true }).click();
  await page.getByText("Biggest battles", { exact: true }).first().waitFor();
  await page.locator(".cr-rank").waitFor();
  await fits(page);
  await page.getByLabel("Record category").selectOption("wormholes");
  await page.getByText(/Level 4 · 75%/).click();
  await page.getByText("Closure contributions").waitFor();
  await fits(page);
  await page.getByRole("link", { name: "View Aster’s profile" }).click();
  await page.getByText("Biggest victory", { exact: true }).waitFor();
  await page.getByText("Most profitable raid").waitFor();
  await page.getByText("Highest rift level", { exact: true }).waitFor();
  await page.getByText("Nox · vs Orion").waitFor();
  await fits(page);
  await page.setViewportSize({ width: 1366, height: 960 });
  await fits(page);

  await page.getByText("Biggest victory", { exact: true }).click();
  await page.getByText("Battle of Nox").waitFor();
});
