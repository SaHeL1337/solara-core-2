import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/lib/miningForecast.ts", formats: ["es"] },
  },
});
const { forecast } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);

const home = { titanium: 0, silicate: 0, isotope: 0, storageCapacity: 5000 };
const miner = { speed: 0.05, capacity: 120, rate: 29 };
function asteroid(ore = 1234) {
  // Bound the search even if a regression makes it check the same instant forever.
  let checks = 0;
  return {
    titanium: ore,
    silicate: 0,
    isotope: 0,
    field: {
      available: ore,
      get demand() {
        assert.ok(++checks <= 32, "Mining forecast failed to converge");
        return [];
      },
    },
  };
}

test("Harvester forecast finishes even with no idle miners or a fractional fill time", () => {
  for (const capacity of [120, 150]) {
    const model = { ...miner, capacity };
    const empty = forecast(asteroid(), home, model, 0, null, 12);
    assert.equal(empty.count, 0);
    assert.equal(empty.cargo, 0);
    const trip = forecast(asteroid(), home, model, 1, null, 12);
    assert.equal(trip.cargo, capacity);
    assert.equal(trip.roundTrip, 480 + Math.ceil((60000 * capacity) / 29) / 1000);
  }
});

test("the last miner can still return with a partial load at either mining rate", () => {
  for (const rate of [24, 29]) {
    const trip = forecast(asteroid(), home, { ...miner, rate }, 20, null, 12);
    assert.equal(trip.recommended, 11);
    assert.equal(trip.cargo, 1234);
    assert.equal(trip.travel, 240);
    assert.equal(trip.roundTrip, 480 + Math.ceil((60000 * 1234) / (11 * rate)) / 1000);
  }
});

test("available ships and storage reservations do not hide the full recommendation", () => {
  const short = forecast(asteroid(), home, miner, 5, null, 12);
  assert.equal(short.needed, 11);
  assert.equal(short.count, 5);
  assert.equal(short.left, 634);
  const reserved = forecast(
    asteroid(),
    { ...home, marketRoom: { titanium: 4400 } },
    miner,
    20,
    null,
    12,
  );
  assert.equal(reserved.count, 5);
  assert.equal(reserved.storageLimited, true);
  assert.equal(reserved.left, 634);
});

test("inbound and active miners reduce the haul without double-counting filled holds", () => {
  const site = {
    ...asteroid(1200),
    field: {
      available: 1200,
      demand: [
        { rate: 120, carry: 0, room: 360, start: 0 },
        { rate: 120, carry: 0, room: 500, start: 300000 },
      ],
    },
  };
  const trip = forecast(site, home, { ...miner, rate: 60 }, 10, 4, 12, 0);
  assert.equal(trip.onArrival, 840);
  assert.equal(trip.cargo, 480);
  assert.equal(trip.left, 240);
  const competing = forecast(site, home, { ...miner, rate: 60 }, 10, 10, 12, 0);
  assert.equal(competing.cargo, 800);
  assert.equal(competing.left, 0);
});

test("a closing field limits the extraction window and blocks late fleets", () => {
  const field = {
    ...asteroid(900),
    field: { available: 900, demand: [], expiresAt: new Date(300000).toISOString() },
  };
  const soon = forecast(field, home, { ...miner, rate: 60 }, 5, null, 12, 0);
  assert.equal(soon.needed, 15);
  assert.equal(soon.cargo, 300);
  assert.equal(soon.left, 600);
  const late = forecast(field, home, miner, 5, null, 12, 60000);
  assert.equal(late.late, true);
  assert.equal(late.cargo, 0);
});

test("uses whole ore, remaining holds and exact arrival at both deadlines", () => {
  const site = {
    ...asteroid(30),
    field: {
      available: 30,
      demand: [
        { start: 15000, rate: 60, carry: 300000, room: 20 },
        { start: 40000, rate: 30, carry: 0, room: 15 },
      ],
    },
  };
  const at = (now) => forecast(site, home, miner, 10, null, 2, now);
  assert.equal(at(19999).onArrival, 1);
  assert.equal(at(19999).recommended, 1);
  for (const offset of [0, 1]) {
    const plan = at(20000 + offset);
    assert.equal(plan.lateReason, "Too late · Depleted before arrival");
    assert.equal(plan.recommended, 0);
    assert.equal(plan.count, 0);
  }
  site.field.demand = [];
  site.field.expiresAt = new Date(60000).toISOString();
  assert.equal(at(19999).late, false);
  assert.equal(at(20000).lateReason, "Too late · Expires before arrival");
  assert.equal(at(20001).recommended, 0);
});

test("warns about redundant holds only for sufficient uncontested capacity without expiry", () => {
  const site = asteroid(120);
  site.field = {
    available: 120,
    committed: true,
    demand: [{ start: 60000, rate: 24, room: 120, carry: 0 }],
  };
  const estimate = () => forecast(site, home, miner, 4, null, 2, 0).speedOnly;
  assert.equal(estimate(), true);
  site.field.contested = true;
  assert.equal(estimate(), false);
  site.field.contested = false;
  site.field.expiresAt = new Date(500000).toISOString();
  assert.equal(estimate(), false);
  site.field.expiresAt = null;
  site.field.demand[0].room = 119;
  assert.equal(estimate(), false);
});
