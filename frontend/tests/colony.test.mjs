import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/pages/game/colony/terrain.ts", formats: ["es"] },
  },
});
const { layout, routes } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);
const worlds = readdirSync("public/scenes/terrain")
  .filter((name) => name.endsWith(".webp"))
  .map((name) => name.slice(0, -5).toUpperCase());
const sources = { titanium: "TITANIUM_MINE", silicate: "SILICATE_MINE", isotope: "ISOTOPE_COLLECTOR" };

test("each landscape has stable sites and one delivery line per resource into Storage", () => {
  assert.equal(worlds.length, 6);
  for (const world of worlds) {
    const sites = layout(world, "home");
    assert.deepEqual(sites, layout(world, "home"));
    assert.equal(new Set(sites.map((p) => p.type)).size, 10);
    const plots = sites.map((site) => ({ ...site, size: 78, level: 10 }));
    const roads = routes(plots);
    assert.equal(new Set(roads.map((r) => r.d)).size, roads.length);
    const freight = roads.filter((r) => r.cargo);
    assert.deepEqual(freight.map((r) => r.cargo).sort(), Object.keys(sources).sort());
    const storage = plots.find((p) => p.type === "STORAGE");
    for (const { cargo, d } of freight) {
      const source = plots.find((p) => p.type === sources[cargo]);
      const points = d.match(/-?[\d.]+/g).map(Number);
      assert(Math.hypot(source.x - points[0], source.y - points[1]) < source.size / 2);
      assert(Math.hypot(storage.x - points.at(-2), storage.y - points.at(-1)) < storage.size / 2);
    }
  }
});

test("construction and empty plots never generate fictitious supply lines", () => {
  const plots = layout("OCEAN", "new").map((site) => ({ ...site, size: 62, level: 1 }));
  const shipments = (sites) =>
    routes(sites)
      .filter((r) => r.cargo)
      .map((r) => r.cargo)
      .sort();
  const withoutStorage = plots.filter((p) => p.type !== "STORAGE");
  assert.deepEqual(routes([]), []);
  assert.deepEqual(routes(plots.slice(0, 1)), []);
  assert.deepEqual(shipments(withoutStorage), []);
  const storage = plots.find((p) => p.type === "STORAGE");
  storage.level = 0;
  storage.building = true;
  assert.deepEqual(shipments(plots), []);
  storage.level = 1;
  plots.find((p) => p.type === "SILICATE_MINE").level = 0;
  assert.deepEqual(shipments(plots), ["isotope", "titanium"]);
});
