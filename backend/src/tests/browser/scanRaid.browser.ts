import { expect, it } from "vitest";
import { player, button, fits, arrive, inventory } from "./game";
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
  const probe = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "SCAN", {
    SCANNER: 10,
  });
  await arrive(probe.id);
  await a.goto("/messages?filter=scan");
  await a.locator(".mail-title").first().click();
  const raid = a.getByRole("region", { name: "Raid estimate" });
  await button(raid, "Attack · 58 Fighters").waitFor();
  expect(await raid.innerText()).toContain("7.200");
  expect(await raid.innerText()).toContain("10 Fighters lost");
  expect(await raid.locator("li").count()).toBe(0);
  await fits(a);
  const id = await launch(a, "Attack · 58 Fighters");
  await a.getByText("Dispatched 58 Fighters from Helios.").waitFor();
  expect(await movement(id)).toMatchObject({
    missionType: "ATTACK",
    originId: "Helios",
    targetId: "Luna",
  });
  expect(await inventory("Helios", "FIGHTER")).toBe(142);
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
