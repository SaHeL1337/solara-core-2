import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "vite";

const bundle = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry: "src/pages/game/battlePlan.ts", formats: ["es"] },
  },
});
const { counts, deployable, readIntel } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle[0].output[0].code).toString("base64")
);

test("only military ships raid, guard or reinforce, and only conquest can include a Colony Ship", () => {
  const specs = JSON.parse(readFileSync("../backend/src/config/ships.json", "utf8"));
  for (const [type, spec] of Object.entries(specs)) {
    for (const mission of ["ATTACK", "SUPPORT", "HOLD"]) {
      assert.equal(deployable(type, mission, specs), spec.offense > 0);
    }
    assert.equal(deployable(type, "CONQUER", specs), spec.offense > 0 || type === "COLONY_SHIP");
  }
});

test("unknown and observed empty garrisons are distinct, with independent scan dates", () => {
  const createdAt = "2026-03-08T12:00:00Z";
  const garrisonAt = "2026-03-08T08:00:00Z";
  const defensesAt = "2026-03-08T10:00:00Z";
  const partial = { createdAt, resources: { titanium: 100, silicate: 20, isotope: 2 } };
  assert.equal(readIntel(partial).garrison, undefined);
  assert.equal(readIntel(partial).defenses, undefined);
  const known = readIntel({
    ...partial,
    times: { shipsOnPlanet: garrisonAt, buildings: defensesAt },
    shipsOnPlanet: [],
    buildings: [
      { type: "PLANETARY_DEFENSE", level: 4 },
      { type: "SHIELD_GENERATOR", level: 3 },
    ],
  });
  assert.equal(known.garrison, garrisonAt);
  assert.equal(known.defenses, defensesAt);
  assert.equal(known.stocks, createdAt);
  assert.deepEqual(known.opposition, {
    defenders: {},
    defenseLevel: 4,
    shieldLevel: 3,
    stock: partial.resources,
  });
});

test("occupation counts include repeat ships across allied fleets", () => {
  assert.deepEqual(
    counts([
      { type: "FIGHTER", count: 0 },
      { type: "SENTINEL", count: 4 },
      { type: "SENTINEL", count: 10 },
    ]),
    { SENTINEL: 14 },
  );
});
