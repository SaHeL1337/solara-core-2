import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: { write: false, lib: { entry: "src/pages/game/research.ts", formats: ["es"] } },
});
const { layout, plan, routeTo, illustration } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);
const base = JSON.parse(readFileSync("../backend/src/config/techtree.json", "utf8"));
const nodes = {
  ...base,
  PROSPECTING: { requirements: [], classes: [] },
  CARGO_RACKS: { requirements: ["PROSPECTING"], classes: [] },
  SALVAGE: { requirements: ["PROSPECTING"], classes: [] },
  ASSEMBLY: { requirements: ["PRODUCTION_1"], classes: [] },
  INDUSTRIAL: { requirements: ["PRODUCTION_1"], classes: [] },
  QUEUE_1: { requirements: [], classes: [] },
  QUEUE_2: { requirements: ["QUEUE_1"], classes: [] },
  QUEUE_3: { requirements: ["QUEUE_2"], classes: [] },
  FAST_FREIGHT: { requirements: ["AUTO_FREIGHT"], classes: [] },
};

test("all classes have a connected layout with exclusive, individually illustrated projects", () => {
  const keys = Object.keys(nodes);
  const pictures = keys.map((key) => readFileSync("public" + illustration(key)).toString("base64"));
  assert.equal(new Set(pictures).size, keys.length);
  for (const name of ["Harvester", "Bastion", "Commander"]) {
    const { visible, positions, groups } = layout(nodes, name);
    assert.equal(visible.length, keys.length - 2);
    assert.equal(
      new Set(visible.map((id) => JSON.stringify(positions.get(id)))).size,
      visible.length,
    );
    assert.deepEqual([...groups.values()].flat().sort(), [...visible].sort());
    for (const id of visible) {
      assert.ok(!nodes[id].classes.length || nodes[id].classes.includes(name));
      for (const parent of nodes[id].requirements)
        assert.ok(positions.get(parent).tier < positions.get(id).tier);
    }
    assert.equal(positions.get("FAST_FREIGHT").tier, 5);
  }
  const expanded = layout(
    { FUTURE: { requirements: ["FAST_FREIGHT"], classes: [] }, ...nodes },
    "Bastion",
  );
  assert.equal(expanded.positions.get("FUTURE").tier, 6);
});

test("a fork and merge charges each ancestor once and discounts active work", () => {
  const path = routeTo(nodes, "DEEP_MINING");
  assert.deepEqual(path, ["PRODUCTION_1", "EXCAVATION", "COMPRESSION", "ANALYSIS", "DEEP_MINING"]);
  const state = {
    nodes,
    researched: ["PRODUCTION_1", "EXCAVATION"],
    queue: [{ nodeId: "COMPRESSION", finishedAt: new Date(35000).toISOString() }],
  };
  const result = plan(state, path, 12000);
  assert.equal(result.cost, nodes.ANALYSIS.costFlux + nodes.DEEP_MINING.costFlux);
  assert.equal(
    result.seconds,
    23 + nodes.ANALYSIS.buildTimeInSeconds + nodes.DEEP_MINING.buildTimeInSeconds,
  );
  assert.equal(result.next, "ANALYSIS");
  assert.equal(plan({ ...state, researched: path }, path, 50000).cost, 0);
});
