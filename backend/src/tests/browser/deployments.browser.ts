import { it } from "vitest";
import game from "../../config/game.json";
import { fits, player } from "./game";
import { colony } from "./universe";
import { dashboard } from "../../modules/admin/deployments";

it("keeps the active deployment separate from pending builds and links the full range", async () => {
  game.gameAdmins.push("Aster");
  try {
    await colony("Helios", "Aster", 10);
    const page = await player("Aster");
    const now = Math.floor(Date.now() / 1000);
    const base = "d".repeat(40);
    const commit = "ebf1282ad925eee4fd1948b6709e8a5d502bd2c4";
    const live = { commit, build: 33, run: 53221530664, attempt: 1, deployedAt: now - 900 };
    const pending = { commit: "a".repeat(40), build: 34, run: 53221530999, attempt: 1, status: "manual" };
    const events = [{ ...live, base, status: "live", at: live.deployedAt },
      { commit: base, build: 31, status: "live", at: now - 3600 }];
    const changes = { [base + "..." + commit]: { commits: [base, commit], pulls: [
      { number: 42, issues: [41] }, { number: 40, issues: [] },
    ] } };
    const health = { at: now, checks: Object.fromEntries(
      ["frontend", "backend", "worker", "bots", "db"].map((name) => [name, "healthy"])) };
    await page.route("**/api/admin/deployments", (route) =>
      route.fulfill({ json: dashboard({ live, pending, events }, null, changes, health) }));
    await page.goto("/admin");
    await page.getByRole("link", { name: "Deployments" }).click();
    await page.getByText("Manual intervention required").waitFor();
    await page.locator('a[href$="/issues/41"]').waitFor();
    await page.locator('a[href$="/pull/42"]').waitFor();
    await fits(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
  } finally {
    game.gameAdmins.pop();
  }
});
