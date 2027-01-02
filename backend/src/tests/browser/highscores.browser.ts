import { expect, it } from "vitest";
import { player, button, fits } from "./game";
import { colony } from "./universe";
import { pageSize, refreshHighscores } from "../../modules/statistics/highscores";

it("finds my rank on a later page without adding a visible badge", async () => {
  await colony("Helios", "Aster", 10);
  for (let i = 0; i <= pageSize; i++) {
    await colony("World" + i, "Rival" + i, 20 + i, { FIGHTER: 10 + i });
  }
  await refreshHighscores();
  const page = await player("Aster", 1366);
  await page.goto("/highscores");
  await page.locator(".hs-table tbody tr").first().waitFor();
  const mine = page.locator(".hs-table tr.me");
  expect(await mine.count()).toBe(0);
  await button(page, "Find me").click();
  await page.locator("tr.me:focus").waitFor();
  await mine.getByRole("link", { name: /Aster/ }).waitFor();
  expect(await mine.getByRole("rowheader").innerText()).not.toContain("You");
  expect(await page.getByRole("rowheader", { name: /your ranking/ }).count()).toBe(1);
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
});
