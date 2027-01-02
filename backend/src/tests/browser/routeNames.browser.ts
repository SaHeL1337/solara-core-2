import { it, expect } from "vitest";
import { prisma } from "../../lib/prisma";
import { send } from "../../modules/freight/freight";
import { button, fits, player, submit } from "./game";
import { colony } from "./universe";

it("updates the visible shipment and expanded fleet route after renaming its origin", async () => {
  await colony("Helios", "Aster", 10, {}, { TRADING_HUB: 1 });
  await colony("Luna", "Aster", 25);
  await send("Aster", { from: "Helios", to: "Luna", requestId: "first",
    cargo: { titanium: 200, silicate: 0, isotope: 0 } });
  await prisma.fleetMovement.create({ data: {
    originId: "Helios", targetId: "Luna", userId: "Aster", missionType: "SUPPORT",
    arrivalTime: new Date(Date.now() + 300000), ships: { create: { type: "FIGHTER", count: 2 } },
  } });
  const page = await player("Aster", 1366);
  await page.goto("/dashboard");
  const route = page.locator(".fleet-operation");
  await route.filter({ hasText: "Helios" }).click();
  const shipment = page.locator("a.journey").filter({ hasText: "Luna" });
  await shipment.filter({ hasText: "Helios" }).waitFor();
  await button(page, "Rename Helios").click();
  await page.getByLabel("Planet name", { exact: true }).fill("Sunrise");
  await submit(page, "users/rename", () => button(page, "Save name").click());
  await shipment.filter({ hasText: "Sunrise" }).waitFor();
  await page.locator(".manifest-route").filter({ hasText: "Sunrise" }).waitFor();
  expect(await route.innerText()).toContain("Sunrise");
  expect(await route.innerText()).not.toContain("Helios");
  await fits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await route.scrollIntoViewIfNeeded();
  await fits(page);
});
