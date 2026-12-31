import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/lib/flightLeg.ts", formats: ["es"] },
  },
});
const { flightLeg } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);

test("shows flight progress without counting time working or on station", () => {
  const iso = (s) => new Date(s * 1000).toISOString();
  const trip = { status: "EN_ROUTE", startTime: iso(0), arrivalTime: iso(100) };
  const back = { ...trip, status: "RETURNING", returnArrivalTime: iso(1500) };
  assert.equal(flightLeg(trip, 40000).progress, 0.4);
  assert.equal(flightLeg({ ...trip, scanSeconds: 20 }, 40000).progress, 0.5);
  assert.equal(flightLeg({ ...trip, arrivalTime: iso(1000), expeditionSeconds: 900 }, 40000).progress, 0.4);
  const delayed = { ...back, arrivalTime: iso(1000), expeditionSeconds: 900, departedAt: iso(1400) };
  assert.equal(flightLeg(delayed, 1200000).progress, 0);
  assert.equal(flightLeg(delayed, 1450000).progress, 0.5);
  assert.equal(flightLeg(back, 1450000).progress, 0.5);
  assert.equal(flightLeg({ ...back, departedAt: iso(1400) }, 1450000).progress, 0.5);
  assert.equal(flightLeg({ ...back, arrivalTime: iso(1400) }, 1450000).progress, 0.5);
  assert.equal(flightLeg({ ...back, scanSeconds: 20 }, 1460000).progress, 0.5);
  assert.equal(flightLeg({ ...back, status: "HOLDING" }, 120000), null);
  assert.equal(flightLeg({ ...back, status: "OPERATING" }, 120000), null);
  assert.equal(flightLeg(trip, 121000).progress, 1);
  assert.equal(flightLeg(trip, -800).progress, 0);
});
