// Decode the actual shipped assets (including frame composition and transparency).
// The regular frontend tests also verify the asset inventory without requiring Sharp.
import { timing } from "./timing.mjs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { milestones } from "./manifest.mjs";
const require = createRequire(import.meta.url);
const sharp = require("sharp");
const buildings = require("../../../backend/src/config/buildings.json");
const ships = require("../../../backend/src/config/ships.json");
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
let count = 0;
async function check(type, path) {
  const anim = sharp("../../public/" + path + "-motion.webp", { animated: true });
  const { width, pageHeight, pages, loop, delay } = await anim.metadata();
  assert.equal(width, pageHeight, path);
  assert.equal(loop, 0, path);
  assert.equal(
    delay.reduce((a, b) => a + b),
    timing(type).reduce((a, b) => a + b),
    path,
  );
  const raw = await anim.ensureAlpha().raw().toBuffer();
  const stride = width * width * 4;
  assert.equal(raw.length, stride * pages, path);
  for (let j = 0; j < pages; j++) {
    const start = j * stride,
      prev = ((j + pages - 1) % pages) * stride;
    let moving = 0;
    for (let i = 0; i < stride; i += 4) {
      const a = start + i,
        b = prev + i;
      const x = (i / 4) % width,
        y = Math.floor(i / 4 / width);
      if (x === 0 || x === width - 1 || y === 0 || y === width - 1)
        assert.equal(raw[a + 3], 0, path + " clipped frame " + j);
      // Include disappearing silhouettes such as the departing shuttle.
      // Premultiply so hidden RGB differences cannot count as motion.
      const alpha = raw[a + 3],
        previousAlpha = raw[b + 3];
      if (!alpha && !previousAlpha) continue;
      if (
        Math.max(
          Math.abs(alpha - previousAlpha),
          Math.abs(raw[a] * alpha - raw[b] * previousAlpha) / 255,
          Math.abs(raw[a + 1] * alpha - raw[b + 1] * previousAlpha) / 255,
          Math.abs(raw[a + 2] * alpha - raw[b + 2] * previousAlpha) / 255,
        ) > 10
      )
        moving++;
    }
    assert.ok(moving > 0, path + " stationary frame " + j);
  }
  count += pages;
}
for (const [type, building] of Object.entries(buildings)) {
  for (const level of milestones(building.maxLevel))
    await check(type, "buildings/models/" + type.toLowerCase() + "-" + level);
}
for (const type of Object.keys(ships)) await check(type, "ships/models/" + type.toLowerCase());
console.log("Verified " + count + " frames including loop transitions.");
