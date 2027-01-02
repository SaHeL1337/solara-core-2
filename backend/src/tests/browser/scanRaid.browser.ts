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
  await a.getByText(/Full scan report/).click();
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
    await a.locator("summary").filter({ hasText: "Battle intel" }).waitFor();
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
    await a.locator("summary").filter({ hasText: "Battle intel" }).click();
    await a.locator(".scan-intel .scan-line").filter({ hasText: "Titanium" }).first()
      .getByText("0", { exact: true }).waitFor();
  }
});
