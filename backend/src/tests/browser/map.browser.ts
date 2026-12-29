import { expect, it } from "vitest";
import { player } from "./game";
import { colony } from "./universe";

it("keeps a planet selectable as its surface spins and respects changes to reduced motion", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster");
  await page.goto("/map?x=10&y=10");
  const marker = page.locator(".sector-marker").filter({ has: page.locator(".planet-mark.own") });
  const image = marker.locator("img");
  const source = () => image.evaluate((img: HTMLImageElement) => img.naturalWidth && img.currentSrc);
  await expect.poll(source).toMatch(/\.svg$/);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(source).toMatch(/#spin$/);
  const firstFrame = await image.screenshot();
  await expect.poll(async () => firstFrame.equals(await image.screenshot())).toBe(false);
  await marker.click();
  await marker.locator(".target-ring").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(source).toMatch(/\.svg$/);
});
