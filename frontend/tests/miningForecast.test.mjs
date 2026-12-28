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
    assert.equal(trip.roundTrip, 480 + Math.ceil(60000 * capacity / 29) / 1000);
  }
});

test("the last miner can still return with a partial load at either mining rate", () => {
  for (const rate of [24, 29]) {
    const trip = forecast(asteroid(), home, { ...miner, rate }, 20, null, 12);
    assert.equal(trip.recommended, 11);
    assert.equal(trip.cargo, 1234);
    assert.equal(trip.travel, 240);
    assert.equal(trip.roundTrip, 480 + Math.ceil(60000 * 1234 / (11 * rate)) / 1000);
  }
});
