import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
const require = createRequire(import.meta.url);
const sharp = require("sharp");
const buildings = require("../../../backend/src/config/buildings.json");

export function milestones(cap) {
  const levels = [1];
  for (let i = 10; i < cap; i += 10) levels.push(i);
  levels.push(cap);
  return levels;
}

// The building base is projected into the colony scene, so give the game
// the actual rendered width of each model rather than a guessed scale factor.
export async function writeManifest() {
  const widths = {};
  for (const [type, building] of Object.entries(buildings)) {
    widths[type] = {};
    for (const level of milestones(building.maxLevel)) {
      const {
        data,
        info: { width },
      } = await sharp("../../public/buildings/models/" + type.toLowerCase() + "-" + level + ".webp")
        .extractChannel("alpha")
        .raw()
        .toBuffer({ resolveWithObject: true });
      let left = width,
        right = 0;
      for (let i = 0; i < data.length; i++)
        if (data[i] > 32) {
          left = Math.min(left, i % width);
          right = Math.max(right, i % width);
        }
      widths[type][level] = Number(((right - left + 1) / width).toFixed(4));
    }
  }
  await writeFile("../../src/lib/buildingModels.json", JSON.stringify(widths, null, 2) + "\n");
}
