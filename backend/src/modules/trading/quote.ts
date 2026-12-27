import gameConfig from "../../config/game.json";
const { fluxBaseRatio: rate, fluxCapacityPerLevel } = gameConfig.trading;
type Resources = typeof rate;
const materials = Object.keys(rate) as (keyof Resources)[];
export function quote(buildings: { type: string; level: number }[], stock: Resources, used: number) {
  const tradingHubLevel = buildings.find((b) => b.type === "TRADING_HUB")?.level ?? 0;
  const totalCapacity = tradingHubLevel * fluxCapacityPerLevel;
  const availableCapacity = Math.max(0, totalCapacity - used);
  const maxFlux = Math.min(
    availableCapacity,
    ...materials.map((key) => Math.floor(stock[key] / rate[key])),
  );
  return { tradingHubLevel, totalCapacity, availableCapacity, maxFlux };
}
