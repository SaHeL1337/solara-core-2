import { mines, type Rules } from "../../config/balance";
import { getBuildingConfig, storageCapacity } from "../buildings/buildings.config.service";
import { getShipConfig, type ShipConfigItem } from "../ships/ships.config.service";
import { materials } from "../mining/rules";
import { cost } from "../../config/balance/points";

export function curves(r: Rules) {
  const warnings: string[] = [];
  const start = r.game.newPlayerSetup;
  const levels: Record<string, number> = start.buildings;
  const storage = (level: number) => storageCapacity(level, r.buildings);
  const maxStorage = storage(r.buildings.STORAGE.maxLevel);
  const maxCrew =
    r.rules.startingCapacity +
    (r.buildings.HOUSING_BLOCK.maxLevel - (levels.HOUSING_BLOCK || 0)) *
      Number.parseFloat(r.buildings.HOUSING_BLOCK.production);
  const buildings = Object.fromEntries(
    Object.entries(r.buildings).map(([type, b]) => {
      let cumulative = 0,
        seconds = 0,
        crew = 0;
      const rows = Array.from({ length: b.maxLevel + 1 }, (_, level) => {
        const c = getBuildingConfig(type, level, level, r.buildings);
        if (level) {
          cumulative += cost(c.cost);
          seconds += c.buildTimeInSeconds;
          crew += c.cost.population;
        }
        const limit = type === "STORAGE" ? storage(Math.max(0, level - 1)) : maxStorage;
        const issue =
          level && materials.some((k) => c.cost[k] > limit)
            ? "Storage limit"
            : crew > maxCrew
              ? "Housing limit"
              : "";
        return {
          level,
          name: b.name,
          cost: c.cost,
          seconds: c.buildTimeInSeconds,
          secondsTotal: seconds,
          cumulative,
          crew,
          output: type === "STORAGE" ? storage(level) : level ? c.production : 0,
          delta: c.productionIncrease,
          required: c.requiredTech ?? [],
          issue,
        };
      });
      const first = rows.find((row) => row.issue);
      if (first)
        warnings.push(
          b.name + " reaches the " + first.issue.toLowerCase() + " at level " + first.level + ".",
        );
      return [type, rows];
    }),
  );
  const ships = Object.fromEntries(
    Object.entries(r.ships).map(([type, s]) => {
      if (materials.some((k) => s.cost[k] > maxStorage) || s.cost.population > maxCrew)
        warnings.push(s.name + " exceeds maximum storage or population.");
      return [
        type,
        Array.from(
          { length: r.buildings.SHIPYARD.maxLevel + 1 },
          (_, level) =>
            getShipConfig(type, level, r.ships as Record<string, ShipConfigItem>)
              .buildTimeInSeconds,
        ),
      ];
    }),
  );
  const used =
    Object.entries(start.buildings).reduce((n, [k, l]) => n + buildings[k][l].crew, 0) +
    Object.entries(start.ships).reduce(
      (n, [k, count]) => n + count * r.ships[k as keyof Rules["ships"]].cost.population,
      0,
    );
  if (used + r.rules.startingCrew > r.rules.startingCapacity)
    warnings.push(
      "Starting assets need " +
        used +
        " crew alongside " +
        r.rules.startingCrew +
        " free. Seeded housing is " +
        r.rules.startingCapacity +
        ".",
    );
  for (const [i, k] of materials.entries()) {
    if (start[k] > storage(levels.STORAGE || 0))
      warnings.push("Starting " + k + " exceeds storage capacity.");
    if (!levels[mines[i]] && start[k] < buildings[mines[i]][1].cost[k])
      warnings.push(
        "No " + k + " production or stock to fund its first mine. Outside income needed.",
      );
    if (r.game.trading.fluxBaseRatio[k] > maxStorage)
      warnings.push("Exchange requires more " + k + " than storage can hold.");
  }
  if (r.game.licensePrices.some(([, v], i, a) => i && v < a[i - 1][1]))
    warnings.push("A later license costs less than an earlier one.");
  const research = Object.fromEntries(
    Object.entries(r.tech).map(([k, t]) => [
      k,
      { name: t.name, flux: t.costFlux, seconds: t.buildTimeInSeconds },
    ]),
  );
  return { buildings, ships, research, warnings };
}
