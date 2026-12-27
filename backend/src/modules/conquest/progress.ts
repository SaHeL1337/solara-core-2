import gameConfig from "../../config/game.json";
import ships from "../../config/ships.json";

const rules = gameConfig.conquest;
const interval = rules.conquestTickIntervalMinutes;

export function holdingPopulation(fleets: { ships: { type: string; count: number }[] }[]) {
  let total = 0;
  for (const fleet of fleets) {
    for (const ship of fleet.ships) {
      total += (ships[ship.type as keyof typeof ships]?.cost.population ?? 0) * ship.count;
    }
  }
  return total;
}

export function conquestChange(required: number, population: number, minutes: number) {
  return population >= rules.minimumPopulationForConquest
    ? (population / rules.populationPerConquestPoint) * minutes
    : -required * (rules.conquestDecayPercent / 100);
}

export function conquestPercent(points: number, goal: number) {
  return goal > 0 ? Math.min(99, Math.floor((points * 100) / goal)) : 0;
}

export function conquestForecast(
  {
    conquestPoints: points,
    conquestPointsRequired: goal,
    lastTickAt,
  }: {
    conquestPoints: number;
    conquestPointsRequired: number;
    lastTickAt: Date;
  },
  population: number,
  now = new Date(),
) {
  const nextTickAt = new Date(lastTickAt.getTime() + interval * 60000);
  const firstUpdate = Math.max(now.getTime(), nextTickAt.getTime());
  const nextChange = conquestChange(goal, population, (firstUpdate - lastTickAt.getTime()) / 60000);
  const perTick = conquestChange(goal, population, interval);
  // A siege at exactly zero survives until it drops below zero.
  const ticks =
    nextChange < 0
      ? Math.floor(points / -nextChange) + 1
      : 1 + Math.max(0, Math.ceil((goal - points - nextChange) / perTick));
  const resolutionAt = new Date(firstUpdate + (ticks - 1) * interval * 60000);
  return {
    progress: conquestPercent(points, goal),
    totalHoldingPopulation: population,
    minimumPopulation: rules.minimumPopulationForConquest,
    serverTime: now,
    nextTickAt,
    nextChange,
    resolutionAt,
    estimatedMinutesRemaining:
      nextChange < 0 ? -1 : Math.ceil((resolutionAt.getTime() - now.getTime()) / 60000),
  };
}
