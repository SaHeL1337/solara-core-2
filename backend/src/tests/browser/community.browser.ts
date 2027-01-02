import { expect, it } from "vitest";
import type { Locator } from "playwright";
import { player, button, fits } from "./game";
import { colony } from "./universe";

for (const width of [1366, 390])
  it("opens Discord separately from the game menu and signed-out landing page at " + width, async () => {
    await colony("Helios", "Aster", 10);
    const page = await player("Aster", width);
    const phone = width === 390;
    const context = page.context();
    // Intercept the external navigation locally. No invite is accepted.
    const invite = "https://discord.gg/b2bdTb8xe";
    await context.route(invite, async route => {
      expect(route.request().headers().referer).toBeUndefined();
      await route.fulfill({ contentType: "text/html", body: "<title>Invite</title>" });
    });
    async function check(link: Locator) {
      const current = page.url();
      expect(await link.getAttribute("href")).toBe(invite);
      expect(await link.getAttribute("target")).toBe("_blank");
      expect(await link.getAttribute("rel")).toContain("noreferrer");
      const [tab] = await Promise.all([
        context.waitForEvent("page"),
        phone ? link.tap() : link.press("Enter"),
      ]);
      await tab.waitForURL(invite);
      expect(await tab.evaluate(() => window.opener === null)).toBe(true);
      await tab.close();
      expect(page.url()).toBe(current);
    }

    await page.goto("/buildings");
    if (phone) await button(page, "More").tap();
    const report = page.getByRole("link", { name: /Report a bug/ });
    await report.scrollIntoViewIfNeeded();
    expect(await report.innerText()).toContain("Discord · #bug-reports");
    await fits(page);
    await check(report);
    await report.waitFor();
    expect(await page.evaluate(() => !!sessionStorage.getItem("test-session"))).toBe(true);
    await page.evaluate(() => sessionStorage.removeItem("test-session"));
    await page.goto("/");
    if (phone) await button(page, "Toggle navigation").tap();
    await button(page, "Log in").waitFor();
    await fits(page);
    const join = page.getByRole("link", { name: "Join Discord" });
    await check(join);
    if (!phone) {
      await page.setViewportSize({ width: 971, height: 768 });
      await join.waitFor();
      await fits(page);
      expect(await page.locator(".masthead").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  });
