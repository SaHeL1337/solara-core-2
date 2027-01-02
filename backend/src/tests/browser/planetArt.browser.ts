import { expect, it } from "vitest";
import { player, fits } from "./game";
import { colony } from "./universe";
import { prisma } from "../../lib/prisma";

it("keeps all six planet markers transparent after the colony panel has loaded", async () => {
  const types = ["BANDED", "OCEAN", "VOLCANIC", "RINGED", "VERDANT", "ICE"] as const;
  for (const [i, planetType] of types.entries()) {
    const id = "Helios" + i;
    await colony(id, "Aster", 10 + i * 3);
    await prisma.spaceObject.update({
      where: { id },
      data: {
        x: 10 + [0, -9, 9][i % 3],
        y: i < 3 ? 10 : 21,
        planet: { update: { planetType } },
      },
    });
  }
  const page = await player("Aster", 1366);
  const planets = page.locator(".celestial:has(picture)");
  const brown = planets.filter({ has: page.locator('img[src$="/colony.svg"]') });
  const ringed = planets.filter({ has: page.locator('img[src$="/planet_4.svg"]') });
  const check = async () => {
    await brown.waitFor();
    expect(await planets.count()).toBe(6);
    expect(await ringed.evaluate(el => getComputedStyle(el, "::before").content)).toBe("none");
    await ringed.locator(".planet-mark.own").waitFor();
    for (const marker of await planets.all()) {
      const style = await marker.evaluate((el) => {
        const { backgroundColor, overflow, borderTopWidth } = getComputedStyle(el);
        return { backgroundColor, overflow, borderTopWidth };
      });
      expect(style).toEqual({ backgroundColor: "rgba(0, 0, 0, 0)", overflow: "visible", borderTopWidth: "0px" });
    }
  };
  await page.goto("/map?x=15&y=10");
  await check();
  await page.goto("/dashboard");
  await page.locator(".colony-stage").waitFor();
  await page.locator('a[href="/map"]').first().click();
  await check();
  await brown.locator(".colony-name").waitFor();
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForFunction(() =>
    document.querySelector<HTMLImageElement>('.celestial img[src$="/colony.svg"]')?.currentSrc.includes("#spin"),
  );
  await check();
});
