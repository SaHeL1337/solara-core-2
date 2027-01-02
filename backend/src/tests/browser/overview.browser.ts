import { expect, it } from "vitest";
import { arrive, player, button, fits } from "./game";
import { colony } from "./universe";
import { prisma } from "../../lib/prisma";
import { fleetService } from "../../modules/fleet/fleet.service";
import { outpost } from "../../modules/frontier/pirates";
import { profileKey } from "../../modules/users/names";

it("keeps a busy overview readable, filterable and keyboard accessible at phone and desktop sizes", async () => {
  await colony(
    "Helios",
    "Aster",
    10,
    {},
    {
      TITANIUM_MINE: 15,
      SILICATE_MINE: 16,
      ISOTOPE_COLLECTOR: 11,
      SHIPYARD: 8,
      HOUSING_BLOCK: 6,
      TRADING_HUB: 1,
      STORAGE: 6,
      GOVERNMENT_BUILDING: 4,
      SHIELD_GENERATOR: 4,
      PLANETARY_DEFENSE: 10,
    },
  );
  const now = Date.now();
  const at = (d: number) => new Date(now + d * 1000).toISOString();
  await prisma.spaceObject.update({
    where: { id: "Helios" },
    data: { name: "Home Planet", planet: { update: { planetType: "ICE" } } },
  });
  const page = await player("Aster", 1650);
  const base = {
    origin: { name: "Home Planet", x: 172, y: 255 },
    startTime: at(-600),
    arrivalTime: at(-130),
    resources: [],
  };
  const fields = Array.from({ length: 10 }, (_, i) => ({
    ...base,
    missionType: "MINE",
    status: "OPERATING",
    id: "m" + i,
    target: {
      id: "field" + i,
      name: i % 2 ? "Shipwreck" : "Metallic Asteroid",
      x: 179 + i,
      y: 250 - i,
    },
    cargoLimit: 330 * (i + 1),
    miningRate: 72 * (i + 1),
    ships: [{ type: "MINER", count: 2 + i }],
    resources: [{ type: "TITANIUM", amount: 170 + i * 46 }],
  }));
  const explorer = {
    ...base,
    id: "e",
    target: { name: "Rich deposit", x: 10, y: 15 },
    missionType: "EXPLORE",
    status: "RETURNING",
    returnArrivalTime: at(60),
    ships: [{ type: "SCANNER", count: 1 }],
  };
  await page.route("**/api/fleet/movements?*", (route) =>
    route.fulfill({
      json: {
        version: "sample",
        data: [
          explorer,
          ...fields,
          { ...fields[0], id: "extra", status: "EN_ROUTE", arrivalTime: at(300), resources: [] },
        ],
      },
    }),
  );
  await page.route("**/api/users/state?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.active.storageCapacity = 103200;
    data.active.marketRoom = { titanium: 21750, silicate: 0, isotope: 8200 };
    data.active.titanium = 16284;
    data.active.isotope = 95000;
    data.active.x = 172;
    data.active.y = 255;
    data.graceUntil = at(30000);
    data.analysis = { points: 9512, target: 30000 };
    data.active.trading = {
      now: at(0),
      total: 3,
      entries: [
        {
          kind: "market",
          due: at(403),
          trade: {
            id: "inbound",
            phase: "TRANSIT",
            partner: "IrisMira",
            other: "Home Planet",
            send: "isotope",
            sendAmount: 4000,
            receive: "titanium",
            receiveAmount: 10000,
            acceptedAt: at(-500),
            arrivesAt: at(403),
            back: at(1306),
          },
        },
        {
          kind: "market",
          due: at(1000),
          trade: {
            id: "sample",
            phase: "DELIVERED",
            partner: "RinNovak",
            other: "Home Planet",
            send: "titanium",
            sendAmount: 915,
            receive: "silicate",
            receiveAmount: 617,
            acceptedAt: at(-2000),
            arrivesAt: at(-300),
            back: at(1000),
          },
        },
        {
          kind: "market",
          due: null,
          trade: {
            id: "listing",
            phase: "OPEN",
            send: "silicate",
            listedAmount: 20000,
            sendAmount: 19800,
            receive: "titanium",
            receiveAmount: 29334,
            maxSeconds: 21600,
          },
        },
      ],
    };
    await route.fulfill({ json: data });
  });
  await page.route("**/api/ships/production?*", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "s",
            shipType: "MINER",
            name: "Miner",
            quantity: 50,
            completedCount: 33,
            startedAt: at(-5),
            durationSec: 17,
            status: "BUILDING",
          },
        ],
      },
    }),
  );
  await page.route("**/api/buildings/buildings?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.data.queue = [
      {
        buildingType: "STORAGE",
        targetLevel: 7,
        status: "BUILDING",
        durationSec: 100,
        startedAt: at(-60),
        finishedAt: at(40),
      },
    ];
    await route.fulfill({ json: data });
  });
  await page.goto("/dashboard");
  const fleet = page.getByRole("region", { name: /Fleet activity/ });
  await fleet.waitFor();
  await page.locator(".colony-stage").waitFor();
  await page.getByText("Storage · Level 7").waitFor();
  const scenePanel = page.locator(".colony-stage");
  const storageSite = page.locator('.colony-site[data-site="STORAGE"]');
  expect(await scenePanel.getAttribute("data-labels")).toBe("levels");
  expect(await storageSite.locator("em").isVisible()).toBe(false);
  await storageSite.locator("svg").waitFor();
  await storageSite.focus();
  expect(await storageSite.locator("em").isVisible()).toBe(true);
  await page.waitForFunction(() => document.querySelector(".overview .stat-row"));
  await button(page, "Show names on buildings").click();
  expect(await scenePanel.getAttribute("data-labels")).toBe("on");
  await button(page, "Hide labels on buildings").click();
  await storageSite.hover();
  await storageSite.locator("em").waitFor();
  await button(page, "Show levels on buildings").click();
  await page.locator(".preview-world").click();
  await button(page, "Reset terrain preview").click();
  // The test browser requests reduced motion. A player can still opt into
  // motion, and the pause control must also stop the WebP animations.
  const mine = page.locator("#art-TITANIUM_MINE");
  expect(await mine.getAttribute("href")).toBe("/buildings/models/titanium_mine-10.webp");
  await button(page, "Play activity").click();
  expect(await mine.getAttribute("href")).toBe("/buildings/models/titanium_mine-10-motion.webp");
  await button(page, "Pause activity").click();
  expect(await mine.getAttribute("href")).toBe("/buildings/models/titanium_mine-10.webp");
  await page.waitForFunction(() => document.querySelector(".overview .stat-row"));
  await fits(page);
  const trades = page.locator(".trade-activity");
  const offer = trades.getByRole("link", { name: /19.800 Silicate.*29.334 Titanium.*1% sold/ });
  expect(await offer.getAttribute("href")).toBe("/trading?tab=market#market-listing");
  expect(await trades.innerText()).not.toMatch(/Home Planet|No expiry|Market delivery|Trade delivered|Remaining/);
  await trades.getByRole("link", { name: /IrisMira.*Arrives in/ }).waitFor();
  await trades.getByRole("link", { name: /RinNovak.*Returns in/ }).waitFor();
  expect(await trades.getByRole("progressbar").count()).toBe(2);
  const tree = await fleet.ariaSnapshot();
  expect(tree).toContain("% of flight complete");
  expect(tree).toContain("51% full");
  expect(tree).toContain("Outbound");
  const planet = page.getByRole("region", { name: "Planet activity", exact: true });
  expect((await planet.boundingBox())!.y).toBe((await fleet.boundingBox())!.y);
  const scene = await page.locator(".colony-stage").boundingBox();
  expect(scene!.width).toBeGreaterThan(1300);
  expect((await fleet.boundingBox())!.y).toBeGreaterThan(scene!.y + scene!.height);
  const protection = page.getByRole("link", { name: /attack protection left/ });
  const badge = await protection.boundingBox();
  expect(badge!.x).toBeGreaterThan(scene!.x + scene!.width * 0.8);
  expect(badge!.y + badge!.height).toBeLessThan(scene!.y + scene!.height);
  expect(await protection.getAttribute("href")).toBe("/wiki/map#attack-protection");
  const titanium = page.locator(".balances").getByRole("button", { name: /^Titanium/ });
  const stock = page.getByRole("dialog", { name: "Resource details" });
  await titanium.hover();
  const preview = page.locator(".balance-preview");
  await preview.getByText(/Full in/).waitFor();
  expect(await preview.innerText()).toContain("/ 81.450");
  const hourly = await preview.getByText(/Per hour/).locator("b").innerText();
  const daily = (Number(hourly.split(".").join("")) * 24).toLocaleString("de-DE");
  expect(await preview.getByText(/Per day/).locator("b").innerText()).toBe("+" + daily);
  expect(await preview.innerText()).not.toMatch(/Mine|Harvester|Level/);
  await page.keyboard.press("Escape");
  await page.locator(".balance-preview").waitFor({ state: "hidden" });
  await titanium.focus();
  await page.keyboard.press("Enter");
  await stock.getByText("Level 15", { exact: true }).waitFor();
  expect(await stock.getByText("Harvester class", { exact: false }).isVisible()).toBe(true);
  expect(await stock.innerText()).toContain("+" + daily);
  expect(await stock.innerText()).not.toMatch(/Total per hour|Ore analysis|Population/);
  expect(await stock.getByRole("link", { name: /21.750 reserved/ }).getAttribute("href")).toBe(
    "/trading?tab=market",
  );
  await button(stock, "Isotope").click();
  await stock.getByText("Storage full").waitFor();
  expect(await stock.innerText()).not.toContain("Full in");
  await stock.getByRole("button", { name: /Silicate/ }).click();
  await stock.getByText("Level 16", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await stock.waitFor({ state: "hidden" });
  await button(page, "Hide colony").click();
  expect(await protection.isVisible()).toBe(true);
  await button(page, "Show colony").click();
  await page.locator(".colony-stage").waitFor();
  expect(tree).toContain("From Rich deposit to Home Planet");
  expect(tree).toContain("Mining holds filled");
  expect(tree).toContain("Return flight");
  expect(tree).toContain("Time remaining");
  for (const width of [1650, 1370, 1280, 1024, 800, 390, 320]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 1050 });
    await fits(page);
    expect(await trades.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (width === 1650) expect((await offer.boundingBox())!.height).toBeLessThan(60);
    expect(await page.locator(".ledger .resource-label span").first().isVisible()).toBe(true);
    if (width < 600) {
      expect(await protection.isVisible()).toBe(true);
      const map = await page
        .locator(".vista-actions")
        .getByRole("link", { name: /View map/ })
        .boundingBox();
      const shield = await protection.boundingBox();
      expect(shield!.x).toBeGreaterThan(map!.x + map!.width);
      await page.locator(".balances").getByRole("button", { name: /^Flux/ }).click();
      await stock.getByText(/4.756 \/ 15.000 ore equivalents/).waitFor();
      expect(
        await stock.getByRole("progressbar", { name: "Ore analysis" }).getAttribute("value"),
      ).toBe("9512");
      expect(await stock.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await button(stock, "Close resources").click();
      await titanium.click();
      await stock.getByText("Level 15", { exact: true }).waitFor();
      expect(await stock.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await button(stock, "Close resources").click();
      expect((await fleet.boundingBox())!.y).toBeLessThan((await planet.boundingBox())!.y);
      await page.getByRole("link", { name: "Planet activity", exact: true }).click();
      expect(await planet.evaluate((el) => document.activeElement === el)).toBe(true);
    }
  }
  await page.locator(".stat-row").first().click();
  await page
    .getByRole("dialog", { name: "Mining statistics" })
    .getByText("Yesterday", { exact: true })
    .waitFor();
  await button(page, "Close statistics").click();
  const returning = fleet.getByRole("button", { name: /Rich deposit.*Home Planet.*Returning/i });
  await returning.focus();
  await page.keyboard.press("Enter");
  await fleet.getByText("Composition").waitFor();
  await fits(page);
  expect(await returning.getAttribute("aria-expanded")).toBe("true");
  await page.keyboard.press("Enter");
  await button(fleet, "Show 7 more operations").click();
  expect(await fleet.getByRole("link", { name: /Mining/ }).count()).toBe(10);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("href"))).toBe(
    "/mining/field3",
  );
  await fleet.getByLabel("Direction").selectOption("INBOUND");
  expect(await fleet.getByRole("link", { name: /Mining/ }).count()).toBe(0);
  await returning.waitFor();
});

it("shows a build link and no time estimate for a missing mine", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster", 320);
  await page.goto("/dashboard");
  const header = page.locator(".balances");
  const titanium = header.getByRole("button", { name: /^Titanium/ });
  await titanium.hover();
  await header.getByText("No production").waitFor();
  expect(await header.innerText()).not.toContain("Full in");
  await titanium.click();
  const stock = page.getByRole("dialog", { name: "Resource details" });
  const build = stock.getByRole("link", { name: /Build Titanium Mine/ });
  await build.waitFor();
  expect(await build.getAttribute("href")).toBe("/buildings#TITANIUM_MINE");
  await button(stock, "Close resources").click();
  await header.getByRole("button", { name: /^Population/ }).click();
  expect(await stock.getByRole("link", { name: /Housing Block/ }).getAttribute("href")).toBe(
    "/buildings#HOUSING_BLOCK",
  );
});

it("lets players inspect building stages, including a cap between milestones", async () => {
  await colony("Vega", "Sol", 10, {}, { SHIELD_GENERATOR: 20 });
  const page = await player("Sol", 390);
  await page.goto("/wiki/shield-generator");
  const thumbnail = button(page, "Inspect Shield Generator · Lv. 20–24");
  await thumbnail.click();
  const viewer = page.getByRole("dialog", { name: "Model viewer" });
  const model = viewer.locator("img");
  expect(await model.getAttribute("src")).toBe("/buildings/models/shield_generator-20.webp");
  await page.keyboard.press("ArrowRight");
  expect(await model.getAttribute("src")).toBe("/buildings/models/shield_generator-25.webp");
  await button(viewer, "Play").click();
  expect(await model.getAttribute("src")).toBe("/buildings/models/shield_generator-25-motion.webp");
  await model.evaluate((img: HTMLImageElement) => img.decode());
  await fits(page);
  await page.keyboard.press("Escape");
  await viewer.waitFor({ state: "hidden" });
  expect(await thumbnail.evaluate((node) => node === document.activeElement)).toBe(true);
});

it("links both legs of a raid to the original locations and the commander at dispatch", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 5 });
  await colony("Luna", "original-owner", 22);
  await colony("Terra", "Beryl", 35);
  await prisma.user.update({ where: { id: "original-owner" }, data: { displayName: "Orion" } });
  const raid = await fleetService.dispatchFleet("Aster", "Helios", "Luna", "ATTACK", { FIGHTER: 5 });
  const page = await player("Aster");
  const fleet = page.getByRole("region", { name: /Fleet activity/ });
  const details = fleet.locator(".manifest");
  const panel = page.getByRole("region", { name: "Map details" });
  for (const returning of [false, true]) {
    if (returning) {
      await prisma.planet.update({ where: { id: "Luna" }, data: { ownerId: "Beryl" } });
      await arrive(raid.id);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    const orders = page.waitForResponse(r => r.url().includes("/api/fleet/movements?"));
    await page.goto("/dashboard");
    expect(await (await orders).text()).not.toContain("original-owner");
    const toggle = fleet.getByRole("button", {
      name: returning ? /Luna.*Helios.*Returning/ : /Helios.*Luna.*Outbound/,
    });
    await toggle.press("Enter");
    expect(await toggle.getByRole("link").count()).toBe(0);
    const profile = details.getByRole("link", { name: /Orion/ });
    expect(await profile.getAttribute("href")).toBe("/profile/" + profileKey("original-owner"));
    expect(await details.innerText()).not.toContain("Beryl");
    const origin = details.locator("div").filter({ hasText: "Origin" }).getByRole("link");
    const target = details.locator("div").filter({ hasText: "Target" }).getByRole("link");
    expect(await origin.getAttribute("href")).toBe("/map?x=10&y=10&intel=Helios");
    expect(await target.getAttribute("href")).toBe("/map?x=22&y=10&intel=Luna");
    await fits(page);
    await page.keyboard.press("Tab");
    if (returning) await page.keyboard.press("Tab");
    const link = returning ? target : origin;
    expect(await link.evaluate(el =>
      el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none",
    )).toBe(true);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    await panel.getByRole("heading", { name: returning ? "Luna" : "Helios" }).waitFor();
    // On mobile the sheet nudges the map to keep the selected marker visible.
    await panel.getByText(returning ? "[22, 10]" : "[10, 10]").first().waitFor();
  }
});

it("keeps a vanished pirate destination separate from its replacement on a phone", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 12 });
  await prisma.spaceObject.create({
    data: {
      ...outpost("camp"), id: "camp", type: "SITE", x: 0, y: -7,
      siteEnds: new Date(Date.now() + 3600000),
    },
  });
  const raid = await fleetService.dispatchFleet("Aster", "Helios", "camp", "ATTACK", { FIGHTER: 12 });
  const page = await player("Aster", 390);
  await arrive(raid.id);
  await page.goto("/dashboard");
  const fleet = page.getByRole("region", { name: /Fleet activity/ });
  const details = fleet.locator(".manifest");
  await fleet.getByRole("button", { name: /Pirate camp.*Returning/ }).tap();
  const destination = details.getByRole("link", { name: /last known/i });
  expect(await destination.getAttribute("href")).toBe("/map?x=0&y=-7");
  await prisma.spaceObject.delete({ where: { id: "camp" } });
  await prisma.spaceObject.create({
    data: {
      ...outpost("hideout"), id: "replacement", type: "SITE", x: 0, y: -7,
      name: "Replacement outpost",
      siteEnds: new Date(Date.now() + 3600000),
    },
  });
  await page.reload();
  await fleet.getByRole("button", { name: /Pirate site.*Returning/ }).tap();
  expect(await destination.getAttribute("href")).toBe("/map?x=0&y=-7");
  await fits(page);
  await destination.tap();
  await page.getByLabel("Map center and ships at home").getByText("0, -7").waitFor();
  await page.getByAltText(/Replacement outpost/).waitFor();
  expect(await page.getByRole("region", { name: "Map details" }).count()).toBe(0);

  await prisma.fleetMovement.update({ where: { id: raid.id }, data: { targetX: null } });
  await page.goto("/dashboard");
  await fleet.getByRole("button", { name: /Pirate site.*Returning/ }).tap();
  await details.getByText("Location unavailable").waitFor();
  expect(await details.getByRole("link").count()).toBe(1);
});

it("links scans, expeditions, guards and colonization without showing an opponent", async () => {
  await colony("Helios", "Aster", 10, { FIGHTER: 1, SCANNER: 2, COLONY_SHIP: 1 });
  await colony("Port", "Aster", 14);
  await colony("Luna", "Orion", 22);
  await colony("Vega", "SYSTEM", 35);
  await prisma.spaceObject.create({
    data: { id: "hole", name: "Black hole", x: 25, y: 10, type: "BLACK_HOLE" },
  });
  await fleetService.dispatchFleet("Aster", "Helios", "Port", "SUPPORT", { FIGHTER: 1 });
  await fleetService.dispatchFleet("Aster", "Helios", "Luna", "SCAN", { SCANNER: 1 });
  await fleetService.dispatchFleet("Aster", "Helios", "Vega", "CONQUER", { COLONY_SHIP: 1 });
  await fleetService.dispatchFleet("Aster", "Helios", "hole", "EXPLORE", { SCANNER: 1 });
  const page = await player("Aster", 390);
  await page.goto("/dashboard");
  const fleet = page.getByRole("region", { name: /Fleet activity/ });
  const links = fleet.locator(".manifest").getByRole("link");
  for (const [name, id, x] of [
    [/Guard.*Port/i, "Port", 14],
    [/scan.*Luna/i, "Luna", 22],
    [/Colonize.*Vega/i, "Vega", 35],
    [/Recon.*Black hole/i, "hole", 25],
  ] as const) {
    await fleet.getByRole("button", { name }).tap();
    expect(await links.count()).toBe(2);
    expect(await links.last().getAttribute("href")).toBe(`/map?x=${x}&y=10&intel=${id}`);
  }
});
