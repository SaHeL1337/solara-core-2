import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Inspect RIFF chunks without an image decoder so asset checks work in the
// normal test environment. Both files need the same canvas and alpha channel.
const seen = new Set();
function checkAsset(path, animated) {
  const data = readFileSync("public" + path);
  assert.equal(data.toString("ascii", 8, 16), "WEBPVP8X", path);
  assert.ok(data[20] & 0x10, path + " needs transparency");
  assert.equal(!!(data[20] & 0x02), animated, path);
  const width = data.readUIntLE(24, 3) + 1;
  const height = data.readUIntLE(27, 3) + 1;
  assert.equal(height, width, path);
  if (animated) {
    let frames = 0;
    let loops;
    for (let offset = 12; offset + 8 <= data.length;) {
      const type = data.toString("ascii", offset, offset + 4);
      const length = data.readUInt32LE(offset + 4);
      if (type === "ANIM") loops = data.readUInt16LE(offset + 12);
      if (type === "ANMF") frames++;
      offset += 8 + length + (length & 1);
    }
    assert.equal(loops, 0, path + " must loop");
    assert.ok(frames > 1, path + " needs multiple frames");
  }
  const hash = createHash("sha256").update(data).digest("hex");
  assert.ok(!seen.has(hash), path + " repeats an existing asset");
  seen.add(hash);
  return width;
}

export function checkModel(still, animation) {
  assert.equal(checkAsset(still, false), checkAsset(animation, true), still);
}
