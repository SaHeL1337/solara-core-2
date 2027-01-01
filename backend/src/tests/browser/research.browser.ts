import { expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { jobService } from "../../modules/jobs/job.service";
import { advance, button, fits, player, submit } from "./game";
import { colony } from "./universe";

it("follows a five-tier research goal from desktop to phone without auto-spending Flux", async () => {
  await colony("Helios", "Aster", 10);
  const where = { id: "Aster" };
  await prisma.user.update({ where, data: { flux: 400 } });
  const commander = () => prisma.user.findUniqueOrThrow({ where });
  const page = await player("Aster");
  await page.goto("/techtree");
  const node = (id: string) => page.locator("#node-" + id + ":visible");
  await node("FAST_FREIGHT").waitFor();
  expect(await page.locator(".page-title").innerText()).toMatch(/^Research\s+0 \/ 22 complete$/);
  await fits(page);
  expect(await page.locator(".technology").count()).toBe(22);
  await page.locator(".tree-links path").first().waitFor({ state: "attached" });
  expect(await page.locator(".tree-links path").count()).toBe(20);
  await page.setViewportSize({ width: 1060, height: 850 });
  await button(page, "Later tiers").click();
  await button(page, "Earlier tiers").click();
  await page.setViewportSize({ width: 1366, height: 960 });

  // A wrapped fourth tier used to send the branch back to the left edge.
  const path = ["PRODUCTION_1", "PLANNING", "REGIONAL", "AUTO_FREIGHT", "FAST_FREIGHT"];
  let right = -Infinity;
  for (const id of path) {
    const box = await node(id).boundingBox();
    expect(box!.x, id).toBeGreaterThan(right);
    right = box!.x + box!.width;
  }
  await node("FAST_FREIGHT").click();
  const dialog = page.getByRole("dialog", { name: "Technology details" });
  await dialog
    .getByText(/\b336\b/)
    .first()
    .waitFor();
  await submit(page, "techtree/goal", () => button(dialog, "Set research goal").click());
  expect(await commander()).toMatchObject({ researchGoalId: "FAST_FREIGHT", flux: 400 });
  expect(await prisma.researchQueue.count()).toBe(0);

  await page.reload();
  await button(page, "Clear goal").waitFor();
  await page.locator(".tree-links [data-onpath=true]").first().waitFor({ state: "attached" });
  expect(await page.locator(".tree-links [data-onpath=true]").count()).toBe(4);
  await node("PRODUCTION_1").click();
  await submit(page, "techtree/research", () => button(dialog, "Start research").click());
  const order = await prisma.researchQueue.findFirstOrThrow();
  expect(order.nodeId).toBe("PRODUCTION_1");
  await advance(order.finishedAt);
  await jobService.processCompletedResearch();
  expect(await commander()).toMatchObject({ researchGoalId: "FAST_FREIGHT", flux: 399 });
  expect(await prisma.researchQueue.count()).toBe(0);

  // A fresh context cannot inherit a goal from the first browser's local storage.
  const phone = await player("Aster", 390);
  await phone.goto("/techtree");
  await button(phone, "Clear goal").waitFor();
  expect(await phone.locator(".page-title").innerText()).toMatch(/^Research\s+1 \/ 22 complete$/);
  const target = phone.locator("#node-FAST_FREIGHT:visible");
  if (!(await target.isVisible())) {
    await phone
      .locator("summary:visible, button:visible")
      .filter({ hasText: /Logistics/ })
      .first()
      .tap();
  }
  await target.tap();
  const details = phone.getByRole("dialog", { name: "Technology details" });
  await details
    .getByText(/\b335\b/)
    .first()
    .waitFor();
  await fits(phone);
  await phone.setViewportSize({ width: 320, height: 740 });
  await fits(phone);
  expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await phone.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  await submit(phone, "techtree/goal", () => button(phone, "Clear goal").tap());
  expect(await commander()).toMatchObject({ researchGoalId: null, flux: 399 });
  await page.reload();
  await node("FAST_FREIGHT").waitFor();
  expect(await button(page, "Clear goal").count()).toBe(0);
});
