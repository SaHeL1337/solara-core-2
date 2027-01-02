import { prisma } from "../../lib/prisma";
import { expect, it } from "vitest";
import { advance, player, button, fits, arrive, inventory } from "./game";
import { colony, launch, movement, reports } from "./universe";
import { fleetService } from "../../modules/fleet/fleet.service";

it("launches the suggested Fighters from an inbox report and matches real combat", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 200, SCANNER: 10 });
  await colony(
    "Luna",
    "Orion",
    22,
    { SENTINEL: 20 },
    { PLANETARY_DEFENSE: 3, SHIELD_GENERATOR: 20 },
  );
  const a = await player("Aster", 360);
  const noon = new Date();
  noon.setUTCHours(36, 0, 0, 0);
  await advance(noon);
  const probe = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "SCAN", {
    SCANNER: 10,
  });
  await arrive(probe.id);
  await a.goto("/messages?filter=scan");
  await a.locator(".mail-title").first().click();
  const raid = a.getByRole("region", { name: "Raid estimate" });
  // 48 holds for the exposed stock, plus 11 losses to fortified Sentinels.
  await button(raid, "Attack · 59 Fighters").waitFor();
  expect(await raid.innerText()).toContain("7.200");
  expect(await raid.innerText()).toContain("11 Fighters lost");
  expect(await raid.locator("li").count()).toBe(0);
  await fits(a);
  const id = await launch(a, "Attack · 59 Fighters");
  await a.getByText("Dispatched 59 Fighters from Helios.").waitFor();
  expect(await movement(id)).toMatchObject({
    missionType: "ATTACK",
    originId: "Helios",
    targetId: "Luna",
  });
  expect(await inventory("Helios", "FIGHTER")).toBe(141);
  await arrive(id);
  expect((await reports("Aster", "combat"))[0]).toMatchObject({
    attackerWon: true,
    attackerShipsAfter: { FIGHTER: 48 },
    lootedResources: { titanium: 2400, silicate: 2400, isotope: 2400 },
  });
});

it("warns before a cargo-only attack in a partial message and on the map", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 12, SCANNER: 3 });
  await colony("Luna", "Orion", 22, { SENTINEL: 50 });
  const a = await player("Aster");
  const probe = await fleetService.dispatchFleet(
    "Aster",
    "Helios",
    "Luna",
    "SCAN",
    { SCANNER: 2 },
    "QUICK",
  );
  await arrive(probe.id);
  await a.goto("/messages?filter=scan");
  await a.locator(".mail-title").first().click();
  const check = async () => {
    const raid = a.getByRole("region", { name: "Raid estimate" });
    await button(raid, "Attack · 12 Fighters").waitFor();
    expect(await raid.innerText()).toContain("60 Fighters for cargo only");
    expect(await raid.innerText()).toContain("Garrison not visible");
    expect(await raid.innerText()).toContain("Fleets away not visible");
    expect(await raid.innerText()).toContain("1.800 of 9.000");
    await fits(a);
  };
  await check();
  await a.goto("/map?x=22&y=10&intel=Luna");
  await a.getByText("Report", { exact: true }).click();
  await check();
  expect(await inventory("Helios", "FIGHTER")).toBe(12);
});

it("counts the scanned fleet expected back before impact and warns the raider", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 200, SCANNER: 10 });
  await colony("Luna", "Orion", 22, { FIGHTER: 80 });
  await colony("Moon", "Vega", 28);
  const a = await player("Aster", 390);
  await fleetService.dispatchFleet("Orion", "Luna", "Moon", "ATTACK", { FIGHTER: 80 });
  const probe = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "SCAN", {
    SCANNER: 10,
  });
  await arrive(probe.id);
  await a.goto("/messages?filter=scan");
  await a.locator(".mail-title").first().click();
  const raid = a.getByRole("region", { name: "Raid estimate" });
  await raid.getByText(/1 fleet away at scan time. Counted 80 ships/).waitFor();
  expect(await raid.innerText()).not.toContain("not visible");
  expect(await button(raid, "Attack · 60 Fighters").count()).toBe(0);
  await raid.getByRole("button", { name: /Attack · / }).waitFor();
  await fits(a);
});

it("recalculates an open raid at dusk and reports the scheduled night defense", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 200, SCANNER: 10 });
  await colony(
    "Luna",
    "Orion",
    22,
    { SENTINEL: 20 },
    { PLANETARY_DEFENSE: 3, SHIELD_GENERATOR: 20 },
  );
  const a = await player("Aster", 360);
  const time = new Date();
  time.setUTCHours(45, 45, 0, 0);
  await advance(time);
  const probe = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "SCAN", {
    SCANNER: 10,
  });
  await arrive(probe.id);
  await a.goto("/messages?filter=scan");
  await a.locator(".mail-title").first().click();
  const raid = a.getByRole("region", { name: "Raid estimate" });
  await button(raid, "Attack · 59 Fighters").waitFor();
  time.setUTCMinutes(52);
  await advance(time);
  await raid.getByText("Arrives 22:00 UTC · Night defense +100%").waitFor();
  const attack = raid.getByRole("button", { name: /Attack · / });
  const label = await attack.innerText();
  expect(label).not.toContain("59 Fighters");
  await fits(a);
  const id = await launch(a, label);
  await arrive(id);
  expect((await reports("Aster", "combat"))[0]).toMatchObject({
    nightDefense: true,
    attackerWon: true,
  });
  await a.goto("/messages?filter=combat");
  await a.locator(".mail-title").first().click();
  await a.getByText("Night defense · +100% at impact").waitFor();
  await a.locator(".night-clock").click();
  await a.getByRole("heading", { name: /^Night defense/ }).waitFor();
  await fits(a);
});

it("shows post-raid stock without granting a probe or a garrison observation", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 60, SCANNER: 10 });
  await colony("Luna", "Orion", 22, {}, { SHIELD_GENERATOR: 20 });
  const a = await player("Aster");
  const fleet = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "ATTACK", {
    FIGHTER: 60,
  });
  await arrive(fleet.id);
  for (const width of [1366, 390]) {
    await a.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await a.goto("/map?x=22&y=10&intel=Luna");
    await a.locator(".target-summary").getByText("1.800").waitFor();
    await a.locator(".target-summary").getByText("Unknown").waitFor();
    await a.locator("summary").filter({ hasText: /^Report$/ }).waitFor();
    await fits(a);
  }
  expect(await reports("Aster", "scan")).toHaveLength(0);
});

it("projects post-raid mines on reopening and keeps the original resources in the report", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 100, SCANNER: 10 });
  await colony("Luna", "Orion", 22, {}, { TITANIUM_MINE: 1, SILICATE_MINE: 1 });
  const a = await player("Aster");
  const fleet = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "ATTACK", {
    FIGHTER: 100,
  });
  await arrive(fleet.id);
  const at = Date.now();
  for (const [width, minutes] of [[1366, 12], [390, 24]]) {
    await advance(new Date(at + minutes * 60000));
    await a.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    await a.goto("/map?x=22&y=10&intel=Luna");
    const estimate = a.getByRole("group", { name: "Estimated resources" });
    await estimate.waitFor();
    expect(await estimate.innerText()).toMatch(minutes === 12 ? /91|92/ : /182|183/);
    expect(await estimate.innerText()).toMatch(minutes === 12 ? /61|62/ : /122|123/);
    expect(await a.locator(".target-summary").innerText()).toContain("≈");
    await fits(a);
    await a.locator("summary").filter({ hasText: /^Report$/ }).click();
    await a.locator(".scan-intel .scan-line").filter({ hasText: "Titanium" }).first()
      .getByText("0", { exact: true }).waitFor();
  }
});

it("shows only relevant night arrivals and follows the selected plan through dawn", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 100, SCANNER: 10 });
  await colony("Luna", "Orion", 22);
  await colony("Empty", "SYSTEM", 25);
  const a = await player("Aster");
  const time = new Date();
  const clock = async (hour: number, minute: number) => {
    time.setUTCHours(hour, minute, 0, 0);
    await advance(time);
  };
  const open = () => a.goto("/map?x=22&y=10&intel=Luna");
  const panel = a.getByRole("region", { name: "Map details" });
  const notice = panel.locator(".planet-clock");
  await clock(37, 0);
  await open();
  await panel.getByText("No scan report").waitFor();
  expect(await notice.count()).toBe(0);
  await a.locator(".night-clock").getByText("Day").waitFor();
  await clock(21, 51);
  const raid = () => fleetService.dispatchFleet("Aster", "Helios", "Luna", "ATTACK", { FIGHTER: 10 });
  await raid();
  await open();
  await panel.getByText("Active fleets · 1").waitFor();
  expect(await notice.count()).toBe(0);
  await clock(21, 52);
  await raid();
  await open();
  await notice.getByText(/Night defense \+100% at arrival/).waitFor();
  expect(await notice.innerText()).toContain("Arrival 2 · 22:00 UTC");
  expect(await notice.innerText()).not.toContain("21:59");
  const help = notice.getByRole("link");
  expect(await help.getAttribute("href")).toBe("/wiki/combat#night-defense");
  await help.focus();
  expect(await help.evaluate(el => document.activeElement === el)).toBe(true);
  await fits(a);
  await clock(23, 0);
  await notice.getByText(/Ends 08:00 UTC/).waitFor();
  await clock(24, 15);
  await a.setViewportSize({ width: 390, height: 844 });
  await a.locator(".night-clock").getByText("Night +100%").waitFor();
  await notice.getByText(/Ends 08:00 UTC/).waitFor();
  await fits(a);
  await a.goto("/map?x=25&y=10&intel=Empty");
  await panel.getByText("Uninhabited").waitFor();
  expect(await notice.count()).toBe(0);
  await clock(7, 52);
  await open();
  await button(panel, "Attack").click();
  const dialog = a.getByRole("dialog");
  const quantity = dialog.getByLabel("Fighter quantity", { exact: true });
  await quantity.fill("10");
  await dialog.getByText("08:00 UTC · Ends before arrival").waitFor();
  await quantity.fill("0");
  await dialog.getByText("08:00 UTC · Ends before arrival").waitFor({ state: "hidden" });
  await clock(8, 0);
  await dialog.locator(".planet-clock").waitFor({ state: "hidden" });
  await fits(a);
});

it("shows one shared intel age, then distinct ages after a partial scan and an interception", async () => {
  await colony("Helios", "Aster", 10, { SCANNER: 10 });
  await colony("Luna", "Orion", 22);
  const a = await player("Aster");
  const now = new Date();
  now.setUTCHours(37, 0, 0, 0);
  await advance(now);
  const at = (hours: number) => new Date(+now - hours * 3600000).toISOString();
  const data = {
    ownerId: "Orion", resistance: "Low", shipsOnPlanet: [],
    resources: { titanium: 3250, silicate: 1200, isotope: 500 },
    times: { resources: at(23), shipsOnPlanet: at(23) },
  };
  await prisma.scanReport.create({ data: {
    userId: "Aster", planetId: "Luna", data, createdAt: new Date(at(23)),
  } });
  const panel = a.getByRole("region", { name: "Map details" });
  const open = async () => {
    await a.goto("/map?x=22&y=10&intel=Luna");
    await panel.getByText("Report", { exact: true }).waitFor();
    await button(panel, "Scan (basic)").waitFor();
    await button(panel, "Scan (advanced)").waitFor();
    await panel.getByText("0 ships").waitFor();
    await fits(a);
  };
  await open();
  expect(await panel.locator(".intel-age").count()).toBe(1);
  await panel.getByLabel("Garrison and resources observed 23h ago").waitFor();
  expect(await panel.innerText()).not.toContain("resistance");
  await panel.getByText("Report", { exact: true }).click();
  await panel.getByText("Low resistance").waitFor();
  await prisma.scanReport.updateMany({
    data: { createdAt: now, data: { ...data, failed: true, times: { ...data.times, resources: at(2) } } },
  });
  await a.setViewportSize({ width: 390, height: 844 });
  await open();
  expect(await panel.locator(".intel-age").count()).toBe(2);
  await panel.getByLabel("Garrison observed 23h ago").waitFor();
  await panel.getByLabel("Resources observed 2h ago").waitFor();
  await panel.getByText("Scan intercepted", { exact: true }).waitFor();
  await a.setViewportSize({ width: 320, height: 760 });
  await fits(a);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
