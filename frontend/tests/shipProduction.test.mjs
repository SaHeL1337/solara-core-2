import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/lib/shipProduction.ts", formats: ["es"] },
  },
});
const { orderProgress, finishedShips } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);

const start = Date.UTC(2026, 1, 1);
const fighter = {
  id: "f",
  shipType: "FIGHTER",
  quantity: 10,
  durationSec: 5,
  startedAt: new Date(start).toISOString(),
  completedCount: 0,
  status: "BUILDING",
};

test("batch progress survives worker ticks, late polls and multiple ships finishing at once", () => {
  for (let second = 0; second <= 50; second++) {
    const now = start + second * 1000;
    const before = orderProgress(fighter, now);
    const count = Math.floor(second / 5);
    const after = orderProgress(
      { ...fighter, completedCount: count, startedAt: new Date(start + count * 5000).toISOString() },
      now,
    );
    assert.equal(after.secondsLeft, 50 - second);
    assert.equal(after.finish, start + 50000);
    assert.equal(after.percent, before.percent);
    assert.ok(Math.abs(after.percent - second * 2) < 0.00001);
  }
  assert.equal(orderProgress(fighter, start + 70000).percent, 100);
  assert.equal(orderProgress(fighter, start - 5000).percent, 0);
});

test("one launch for each new hull, including the last one and the start of the next batch", () => {
  const prior = { ...fighter, completedCount: 8 };
  const miner = { ...fighter, id: "m", shipType: "MINER", status: "PENDING", startedAt: null };
  const done = { ...fighter, completedCount: 10, status: "COMPLETED" };
  const next = { ...miner, completedCount: 1, status: "BUILDING" };
  assert.deepEqual(finishedShips([prior, miner], [done, next]), [
    { id: "f-9", type: "FIGHTER" },
    { id: "f-10", type: "FIGHTER" },
    { id: "m-1", type: "MINER" },
  ]);
  assert.deepEqual(finishedShips([next], [next]), []);
  assert.deepEqual(finishedShips([], [done, next]), []);
  assert.deepEqual(finishedShips([prior], []), []);
});
