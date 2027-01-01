import { checkModel } from "./modelAssets.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/lib/buildingArt.ts", formats: ["es"] },
  },
});
const { buildingArt, buildingMilestones, buildingModel } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);

const buildings = JSON.parse(readFileSync("../backend/src/config/buildings.json", "utf8"));

test("unbuilt previews, ten-level milestones and final models follow completed levels", () => {
  for (const [type, { maxLevel }] of Object.entries(buildings)) {
    const expected = [];
    for (let level = 0; level <= maxLevel; level++) {
      if (level === 1 || (level > 0 && level % 10 === 0) || level === maxLevel) {
        expected.push(level);
      }
      const model = buildingModel(type, level);
      assert.equal(model.stage, expected.length, type);
      assert.ok(model.width > 0 && model.width <= 1, type);
      assert.equal(
        buildingArt(type, level),
        `/buildings/models/${type.toLowerCase()}-${expected.at(-1) ?? 1}.webp`,
      );
    }
    assert.deepEqual(buildingMilestones(type), expected, type);
    assert.equal(buildingArt(type, maxLevel + 1), buildingArt(type, maxLevel));
  }
});

test("each building milestone has a distinct animated model and matching still", () => {
  for (const type of Object.keys(buildings)) {
    for (const level of buildingMilestones(type)) {
      checkModel(buildingArt(type, level), buildingArt(type, level, true));
    }
  }
});
