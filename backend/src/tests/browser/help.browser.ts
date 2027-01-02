import { expect, it } from "vitest";
import { player, button, fits } from "./game";
import { colony } from "./universe";

it("keeps statistics and map help icon-only and keyboard accessible", async () => {
  await colony("Helios", "Aster", 10, {}, { TITANIUM_MINE: 10, SHIPYARD: 6, STORAGE: 4 });
  const page = await player("Aster", 1366);
  for (const [view, name, topic] of [
    ["dashboard", "Statistics", "statistics"],
    ["map", "Galaxy map guide", "map"],
  ]) {
    await page.goto("/" + view);
    if (view === "map") await button(page, "Map key").click();
    else {
      await page.locator(".stat-row").first().waitFor();
      await page.getByRole("heading", { name: /^Statistics/ }).waitFor();
    }
    const link = page.getByRole("link", { name: "Wiki · " + name, exact: true });
    expect(await link.innerText()).toBe("");
    expect(await link.getAttribute("title")).toBe("Wiki · " + name);
    await link.focus();
    if (view === "dashboard") {
      for (const width of [1366, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await link.evaluate((e) => e.scrollIntoView({ block: "center" }));
        await fits(page);
      }
    }
    await link.press("Enter");
    await page.waitForURL("**/wiki/" + topic);
  }
});
