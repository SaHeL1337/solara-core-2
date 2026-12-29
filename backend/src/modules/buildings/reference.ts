import { defensePercent, shieldPercent } from "../combat/engine";
import { buildings, mines, rules, ships, tech, trading } from "../../config/balance";
import { siegeDamage } from "../conquest/progress";
import { capacity } from "../freight/freight";
import { hourlyOutput, productionEffects } from "../resources/production";
import { defensePower } from "../rifts/rules";
import { getShipConfig } from "../ships/ships.config.service";
import { getBuildingConfig, governmentDiscount, storageCapacity } from "./buildings.config.service";

type Building = keyof typeof buildings;
export function isBuilding(type: string): type is Building {
  return Object.prototype.hasOwnProperty.call(buildings, type);
}

// Values include the level-zero baseline so that the first gain excludes
// starting storage and housing. Only actual purchases appear in the cost rows.
export function buildingReference(type: Building, owner?: Parameters<typeof productionEffects>[0]) {
  const { name, maxLevel } = buildings[type];
  const levels = Array.from({ length: maxLevel + 1 }, (_, level) => level);
  const rows = levels.slice(1).map((level) => {
    const { cost, buildTimeInSeconds } = getBuildingConfig(type, level - 1, level);
    return { level, cost, seconds: buildTimeInSeconds };
  });
  const research = (ids: string[] = []) => ids.map((id) => ({ id, name: tech[id].name }));
  const requirements = research(getBuildingConfig(type, 0, 1).requiredTech);
  const metrics: { label: string; values: number[]; personal?: number[]; percent?: boolean }[] = [];
  const governmentDiscounts = Array.from(
    { length: buildings.GOVERNMENT_BUILDING.maxLevel + 1 },
    (_, n) => governmentDiscount(n),
  );
  const hulls = [];
  const mine = mines.find((m) => m === type);
  if (mine) {
    const effects = owner ? productionEffects(owner, rules.harvesterPercent) : [];
    const hourly = levels.map((level) => hourlyOutput(mine, level, effects));
    for (const [label, hours] of [
      ["Per hour", 1],
      ["Per day", 24],
    ] as const) {
      metrics.push({
        label,
        values: hourly.map((o) => o.base * hours),
        personal: effects.length ? hourly.map((o) => o.total * hours) : undefined,
      });
    }
  } else if (type === "GOVERNMENT_BUILDING") {
    metrics.push({ label: "Time saved", percent: true, values: governmentDiscounts });
  } else if (type === "STORAGE") {
    metrics.push({ label: "Per material", values: levels.map((n) => storageCapacity(n)) });
  } else if (type === "HOUSING_BLOCK") {
    metrics.push({
      label: "Population cap",
      values: levels.map(
        (n) => rules.startingCapacity + getBuildingConfig(type, n, n + 1).production,
      ),
    });
  } else if (type === "TRADING_HUB") {
    metrics.push(
      { label: "Cargo space", values: levels.map(capacity) },
      { label: "Flux slots", values: levels.map((n) => n * trading.fluxCapacityPerLevel) },
    );
  } else if (type === "PLANETARY_DEFENSE") {
    metrics.push(
      { label: "Siege volley", values: levels.map(siegeDamage) },
      { label: "Wormhole defense", values: levels.map((n) => defensePower([], n)) },
      { label: "Garrison bonus", values: levels.map(defensePercent), percent: true },
    );
  } else if (type === "SHIELD_GENERATOR") {
    metrics.push({ label: "Stock protected", values: levels.map(shieldPercent), percent: true });
  } else if (type === "SHIPYARD") {
    for (const key of Object.keys(ships)) {
      const spec = getShipConfig(key, 1);
      const minimum = spec.requirements.SHIPYARD;
      hulls.push({
        name: spec.name,
        minimum,
        classes: spec.allowedClasses,
        requirements: research(spec.requiredTech),
        seconds: levels.map((n) => (n < minimum ? null : getShipConfig(key, n).buildTimeInSeconds)),
      });
    }
  }
  return { type, name, maxLevel, requirements, metrics, hulls, rows, governmentDiscounts };
}
