import { expect, it } from "vitest";
import { colony } from "../../tests/colony";
import { prisma } from "../../lib/prisma";
import { fleetService } from "../fleet/fleet.service";
import { profileKey } from "../users/names";
import { fighterRaid, scanRaid } from "./raid";

const now = new Date();
const resources = { titanium: 300, silicate: 0, isotope: 0 };
const complete = { resources, shipsOnPlanet: [], shipsAway: [], buildings: [] };
const sentinels = [{ type: "SENTINEL", count: 10 }];
const eta = (seconds: number) => new Date(+now + seconds * 1000).toISOString();
const forecast = (r: Parameters<typeof fighterRaid>[0], available = 100) =>
  fighterRaid(r, false, available, 480, now, now);

it("distinguishes hidden sections from scanned empty fleets", () => {
  expect(forecast(complete)).toMatchObject({ warnings: [], count: 2, losses: 0 });
  const partial = forecast({ resources, buildings: [] });
  expect(partial).toMatchObject({ count: 2, losses: null });
  expect(partial.warnings.join(" ")).toMatch(/Garrison not visible.*Fleets away not visible/);
  const military = forecast({ resources, buildings: [], shipsOnPlanet: [] });
  expect(military.warnings).toHaveLength(1);
  expect(military.warnings[0]).toContain("Fleets away not visible");
  expect(forecast({ failed: true }).blocked).toContain("Scan again");
});

it("accounts for returning fleets without double counting an older away list", () => {
  const away = (seconds?: number) => ({
    ...complete,
    shipsAway: [{ ships: sentinels, returnAt: seconds != null ? eta(seconds) : null }],
  });
  const garrison = forecast({ ...complete, shipsOnPlanet: sentinels });
  expect(forecast(away(480))).toMatchObject({ count: garrison.count });
  expect(forecast(away(481))).toMatchObject({ count: 2 });
  expect(forecast(away())).toMatchObject({ count: garrison.count });
  expect(forecast(away(481)).warnings[0]).toContain("1 fleet away");
  expect(forecast(away()).warnings[0]).toContain("unknown return");
  expect(
    forecast({ ...away(-1), shipsOnPlanet: sentinels, times: { shipsAway: eta(-100) } }),
  ).toMatchObject({ count: garrison.count });
});

it("separates the full cargo target from a short or losing fleet", () => {
  expect(forecast(complete, 1)).toMatchObject({ count: 1, needed: 2, haul: 150, loot: 300 });
  expect(forecast(complete, 0).blocked).toContain("No Fighters");
  expect(forecast({ ...complete, shipsOnPlanet: sentinels }, 1).blocked).toContain("would not win");
});

it("uses the recipient's historical snapshot, never current enemy stock or ships, and checks ownership at dispatch", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 100 });
  await colony("Luna", "Orion", 22, { SENTINEL: 100 });
  await colony("Terra", "Other", 30, { FIGHTER: 100 });
  const commander = profileKey("Orion");
  const message = await prisma.message.create({
    data: {
      senderId: "0",
      recipientId: "Aster",
      title: "Report",
      tags: ["scan"],
      body: JSON.stringify({
        type: "SCAN_RESULT",
        target: { id: "Luna" },
        owner: { key: commander },
        report: complete,
      }),
    },
  });
  const preview = () => scanRaid("Aster", "Helios", "Luna", message.id);
  expect(await preview()).toMatchObject({ needed: 2, count: 2, haul: 300, seconds: 480 });
  expect((await scanRaid("Other", "Terra", "Luna", message.id)).blocked).toBeTruthy();
  await prisma.planet.update({ where: { id: "Luna" }, data: { ownerId: "Other" } });
  expect((await preview()).blocked).toContain("changed");
  await expect(
    fleetService.dispatchFleet(
      "Aster",
      "Helios",
      "Luna",
      "ATTACK",
      { FIGHTER: 2 },
      undefined,
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      commander,
    ),
  ).rejects.toThrow("Ownership changed");
  expect(await prisma.fleetMovement.count()).toBe(0);
});
