import { expect, it } from "vitest";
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
    await page.getByText("Waiting for a sample").waitFor();
    await page.locator('a[href$="/issues/41"]').waitFor();
    await page.locator('a[href$="/pull/42"]').waitFor();
    await fits(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
  } finally {
    game.gameAdmins.pop();
  }
});

it("shows overdue orders immediately and drops stale game health on refresh", async () => {
  game.gameAdmins.push("Aster");
  try {
    await colony("Helios", "Aster", 10);
    const now = Math.floor(Date.now() / 1000);
    const live = { commit: "a".repeat(40), build: 33, run: 53221530664, attempt: 1, deployedAt: now - 900 };
    const services = ["frontend", "backend", "worker", "bots", "db"];
    const state = { live, events: [{ ...live, status: "live", at: live.deployedAt }] };
    const checks = Object.fromEntries(services.map(name => [name, "healthy"]));
    const lastSuccess = Object.fromEntries(["worker", "bots", "production", "settlement", "api_errors",
      "sampling", "database", "returns", "ships", "research"].map(name => [name, now - 24]));
    for (const width of [1366, 390]) {
      const page = await player("Aster", width);
      const sample = {
        at: now - 20,
        botsEnabled: true,
        lastSuccess: { ...lastSuccess, arrivals: now - 292, buildings: now - 225 },
        incidents: { arrivals: "warning", buildings: "warning" },
        overdue: { arrivals: { count: 7, oldestSeconds: 244 }, buildings: { count: 2, oldestSeconds: 138 } },
      };
      await page.route("**/api/admin/deployments", route => route.fulfill({
        json: dashboard(state, null, null, { at: now - 20, checks, game: sample }),
      }));
      await page.goto("/admin/deployments");
      const section = page.getByRole("region", { name: "Game processing" });
      await section.getByText("7 overdue · Oldest 4m 4s").waitFor();
      await section.getByText("degraded", { exact: true }).waitFor();
      await fits(page);
      const summary = section.locator("summary");
      await summary.focus();
      await page.keyboard.press("Enter");
      await section.getByText("Bot ticks").waitFor();
      await fits(page);
      sample.at = now - 400;
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await section.getByText("stale", { exact: true }).waitFor();
      expect(await section.getByText(/healthy|overdue/i).count()).toBe(0);
      sample.at = now;
      sample.botsEnabled = false;
      sample.incidents.arrivals = "critical";
      sample.overdue.arrivals.count = 1000;
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await section.getByText("1.000+ overdue · Oldest 4m 4s").waitFor();
      await section.getByRole("status").getByText("critical").waitFor();
      await summary.click();
      await section.getByText("disabled").waitFor();
      await fits(page);
      Object.assign(sample, { incidents: {}, overdue: {}, lastSuccess: { ...sample.lastSuccess, arrivals: now, buildings: now } });
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await section.getByRole("status").getByText("healthy").waitFor();
      await section.getByText("Processing checks", { exact: false }).waitFor();
      expect(await section.getByText(/overdue/i).count()).toBe(0);
    }
  } finally {
    game.gameAdmins.pop();
  }
});
