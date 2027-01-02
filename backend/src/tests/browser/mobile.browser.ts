import { expect, it } from "vitest";
import { player, button, fits, submit, advance } from "./game";
import { colony } from "./universe";
import { prisma } from "../../lib/prisma";
import { finishBuildings } from "../../modules/jobs/production";

it("keeps the tapped building in place when the construction queue grows and empties", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster", 390);
  // Exercise phones that don't implement automatic scroll anchoring.
  await page.goto("/buildings#STORAGE");
  await page.addStyleTag({ content: ".game-space{overflow-anchor: none}" });
  const row = page.locator("#STORAGE");
  await row.waitFor();
  await fits(page);
  await page.waitForFunction(() => document.querySelector("main")!.scrollTop > 0);
  const before = (await row.boundingBox())!.y;
  expect(before).toBeGreaterThan(100);
  expect(before).toBeLessThan(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await submit(page, "buildings/queue", () => button(row, "Build").tap());
  const queued = page.locator(".construction li");
  await queued.waitFor();
  expect(Math.abs((await row.boundingBox())!.y - before)).toBeLessThan(2);
  const order = await prisma.buildingQueue.findFirstOrThrow();
  await advance(order.finishedAt);
  await finishBuildings();
  await queued.waitFor({ state: "detached", timeout: 18000 });
  expect(Math.abs((await row.boundingBox())!.y - before)).toBeLessThan(2);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await fits(page);
});

it("keeps the dock free during a failed order and still offers Fleet in More", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster", 320);
  await page.goto("/buildings");
  const dock = page.getByRole("navigation", { name: "Quick navigation" });
  const shipyard = dock.getByRole("link", { name: "Shipyard" });
  await shipyard.waitFor();
  expect(await dock.getByRole("link", { name: "Fleet" }).count()).toBe(0);
  await page.route("**/api/buildings/queue", (route) => route.abort(), { times: 1 });
  await button(page.locator("#TITANIUM_MINE"), "Build").tap();
  const toast = page.locator("[data-sonner-toast]");
  await toast.getByText(/Connection lost/).waitFor();
  await fits(page);
  expect(await toast.count()).toBe(1);
  const box = (await toast.boundingBox())!;
  expect(box.y + box.height).toBeLessThan((await dock.boundingBox())!.y);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await shipyard.tap();
  await page.waitForURL("**/shipyard");
  await toast.locator("[data-close-button]").tap();
  await toast.waitFor({ state: "detached" });
  await button(dock, "More").tap();
  await page.getByRole("dialog", { name: "Game menu" }).getByRole("link", { name: "Fleet" }).tap();
  await page.waitForURL("**/fleet");
});

it("leaves quick navigation tappable after a successful mobile action", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster", 390);
  await prisma.researchedNode.create({ data: { userId: "Aster", nodeId: "PLANNING" } });
  await page.goto("/tags");
  await page.getByPlaceholder(/Mining Sector/).fill("Capital");
  await page.locator("form button[type=submit]").tap();
  const notice = page.locator('[data-sonner-toast][data-type="success"]');
  await notice.waitFor();
  expect(await notice.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
  await page.locator(".dock").getByRole("link", { name: "Buildings" }).tap();
  await page.locator("#TITANIUM_MINE").waitFor();
  // Swipe up through the order list while the confirmation is still visible.
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: 190, y: 680 }],
  });
  for (const y of [630, 520, 430, 350, 240]) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 190, y }],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await touch.detach();
  await page.waitForFunction(() => document.querySelector("main")!.scrollTop > 100);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await fits(page);
  await page.locator("#PLANETARY_DEFENSE").evaluate((el) => el.scrollIntoView({ block: "end" }));
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const last = (await page.locator("#PLANETARY_DEFENSE").boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(
    (await page.locator(".dock").boundingBox())!.y + 1,
  );
});

it("shows each target model in a full construction queue across an art milestone", async () => {
  await colony("Helios", "Aster", 10, {}, { TITANIUM_MINE: 8, SHIPYARD: 4, STORAGE: 2 });
  await prisma.researchedNode.createMany({
    data: ["QUEUE_1", "QUEUE_2", "QUEUE_3"].map((nodeId) => ({ userId: "Aster", nodeId })),
  });
  const targets = [
    ["TITANIUM_MINE", 9],
    ["TITANIUM_MINE", 10],
    ["STORAGE", 3],
    ["SHIPYARD", 5],
  ] as const;
  await prisma.buildingQueue.createMany({
    data: targets.map(([buildingType, targetLevel], index) => ({
      planetId: "Helios",
      buildingType,
      targetLevel,
      status: index === 0 ? "BUILDING" as const : "PENDING" as const,
      position: index + 1,
      startedAt: index === 0 ? new Date(Date.now() - 15000) : null,
      finishedAt: new Date(Date.now() + (index + 1) * 60000 - 15000),
      durationSec: 60,
      costTitanium: 0,
      costSilicate: 0,
      costIsotope: 0,
      costFlux: 0,
    })),
  });
  const page = await player("Aster", 1366);
  await page.goto("/buildings");
  const images = page.locator(".construction img");
  await images.nth(3).waitFor();
  expect((await images.nth(2).boundingBox())!.y).toBe((await images.nth(3).boundingBox())!.y);
  expect(await images.evaluateAll(nodes => nodes.map(n => n.getAttribute("src")?.split("/").pop()))).toEqual([
    "titanium_mine-1.webp", "titanium_mine-10.webp", "storage-1.webp", "shipyard-1.webp",
  ]);
  expect(await page.locator('.construction img[alt=""]').count()).toBe(4);
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await page.setViewportSize({ width: 320, height: 760 });
  await fits(page);
});
