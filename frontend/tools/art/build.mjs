import { timing } from "./timing.mjs";
import { milestones, writeManifest } from "./manifest.mjs";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { animate } from "./animation.mjs";
import { mesh } from "./kit.mjs";
const require = createRequire(import.meta.url);
const sharp = require("sharp");
const buildings = require("../../../backend/src/config/buildings.json");
const ships = require("../../../backend/src/config/ships.json");
const publish = process.argv.includes("--publish");
const width = publish ? 320 : 288;

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const work = mkdtempSync(join(tmpdir(), "solara-art-"));
const renderer = join(work, "render");
process.on("exit", () => rmSync(publish ? work : renderer, { force: true, recursive: publish }));
execFileSync("g++", ["-std=c++17", "-O3", "-Wall", "render.cpp", "-o", renderer], {
  stdio: "inherit",
});
if (!publish) console.log("Preview directory", work);
async function render(type, model, level, s, fill) {
  const delays = timing(type);
  const frames = publish ? delays.length : 1;
  const ship = !buildings[type];
  const name = type.toLowerCase() + (ship ? "" : "-" + level);
  const base = "../../public/" + (ship ? "ships" : "buildings") + "/models/" + name;
  const proc = spawn(renderer, [width, 2, publish ? 12 : 8, Number(ship), fill], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const chunks = [];
  proc.stdout.on("data", (b) => chunks.push(b));
  const done = once(proc, "close");
  for (let i = 0; i < frames; i++) {
    const data = mesh(() => model(ship ? type : s, i / frames));
    const len = Buffer.alloc(4);
    len.writeUInt32LE(data.length / 40);
    proc.stdin.write(len);
    if (!proc.stdin.write(data)) await once(proc.stdin, "drain");
  }
  proc.stdin.end();
  if ((await done)[0] !== 0) throw Error("render failed for " + name);
  const raw = Buffer.concat(chunks),
    stride = width * width * 4;
  if (raw.length !== frames * stride) throw Error("frame count mismatch");
  const single = { raw: { width, height: width, channels: 4 } };
  const still = sharp(raw.subarray(0, stride), single);
  if (!publish) {
    await still
      .flatten({ background: "#233444" })
      .png()
      .toFile(join(work, name + ".png"));
    return;
  }
  for (let i = 0; i < raw.length; i += 4) {
    if (!raw[i + 3]) continue;
    const x = (i / 4) % width,
      y = Math.floor(i / 4 / width) % width;
    if (x === 0 || x === width - 1 || y === 0 || y === width - 1)
      throw Error("clipped animation " + name);
  }
  const { size } = await still.webp({ quality: 93, alphaQuality: 96 }).toFile(base + ".webp");
  const anim = await animate(base + "-motion.webp", raw, width, delays);
  const meta = await sharp(base + "-motion.webp").metadata();
  if (!meta.pages || meta.height !== width) throw Error("missing animation " + name);
  console.log(
    name,
    Math.round(size / 1024),
    Math.round(anim.size / 1024),
    "KiB",
    meta.pages,
    "frames",
  );
}
const types = process.argv
  .slice(2)
  .filter((v) => !v.startsWith("--"))
  .map((v) => v.toUpperCase());
for (const type of types.length ? types : [...Object.keys(buildings), ...Object.keys(ships)]) {
  if (ships[type]) {
    await render(
      type,
      (await import("./ships.mjs")).ship,
      0,
      0,
      ["SENTINEL", "BATTLESHIP", "BULWARK", "DREADNOUGHT"].includes(type) ? 0.84 : 0.89,
    );
  } else {
    if (!Object.hasOwn(buildings, type)) throw Error("Unknown building or ship " + type);
    const cap = buildings[type].maxLevel;
    const levels = milestones(cap);
    const { default: model, coverage } = await import("./" + type.toLowerCase() + ".mjs");
    for (const [s, level] of levels.entries())
      await render(
        type,
        model,
        level,
        s,
        coverage?.[s] ?? 0.68 + 0.255 * Math.sqrt(s / (levels.length - 1)),
      );
  }
}
if (publish && (!types.length || types.some((type) => buildings[type]))) await writeManifest();
