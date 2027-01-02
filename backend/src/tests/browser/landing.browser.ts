import { it, expect } from "vitest";
import { player, button, fits } from "./game";

it("opens all six tour slides at full size and restores focus on Escape", async () => {
  for (const width of [1366, 390]) {
    const page = await player("Visitor", width);
    await page.goto("/");
    await page.evaluate(() => sessionStorage.removeItem("test-session"));
    await page.reload();
    await button(page, "Play now").first().waitFor();
    await page.locator("#gameplay").scrollIntoViewIfNeeded();
    const tabs = page.locator(".tour button[aria-pressed]");
    const preview = page.locator(".tour .preview");
    const dialog = page.getByRole("dialog");
    expect(await tabs.count()).toBe(6);
    const images = new Set<string>();
    for (const tab of await tabs.all()) {
      await tab.click();
      const thumb = preview.locator("img");
      await thumb.evaluate((image: HTMLImageElement) => image.decode());
      const src = await thumb.getAttribute("src");
      if (!src) throw new Error("Missing image");
      images.add(src);
      await preview.press("Enter");
      const full = dialog.locator("img");
      await full.waitFor();
      expect(await full.getAttribute("src")).toBe(src);
      expect(await full.getAttribute("alt")).toBe(await thumb.getAttribute("alt"));
      expect(await full.getAttribute("alt")).toBeTruthy();
      await full.evaluate((image: HTMLImageElement) => image.decode());
      await fits(page);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      expect(await preview.evaluate((el) => el === document.activeElement)).toBe(true);
    }
    expect(images.size).toBe(6);
    await page.close();
  }
});
