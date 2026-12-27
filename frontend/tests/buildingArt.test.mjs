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
const { buildingArt, buildingStage } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);

test("completed levels select the same stage throughout each range", () => {
  for (const [level, stage] of [
    [0, 0],
    [1, 1],
    [4, 1],
    [5, 2],
    [9, 2],
    [10, 3],
    [19, 3],
    [20, 4],
    [60, 4],
  ]) {
    assert.equal(buildingStage(level), stage);
    assert.equal(
      buildingArt("STORAGE", level),
      "/buildings/stages/storage-" + Math.max(1, stage) + ".webp",
    );
  }
});

test("each buildable structure has four different transparent WebP assets", () => {
  const buildings = JSON.parse(readFileSync("../backend/src/config/buildings.json", "utf8"));
  const seen = new Set();
  for (const [type, config] of Object.entries(buildings)) {
    assert.equal(buildingStage(config.maxLevel), 4, type);
    for (const level of [1, 5, 10, 20]) {
      const file = buildingArt(type, level);
      const data = readFileSync("public" + file);
      assert.equal(data.toString("ascii", 8, 16), "WEBPVP8X", file);
      assert.ok(data[20] & 0x10, file + " has an alpha channel");
      const content = data.toString("base64");
      assert(!seen.has(content), file);
      seen.add(content);
    }
  }
});
