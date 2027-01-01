import type { Intel } from "./Scanning";

export type Counts = Record<string, number>;
export type Specs = Record<
  string,
  { name: string; offense: number; cost?: { population?: number } }
>;
export type CombatMission = "ATTACK" | "CONQUER" | "SUPPORT" | "HOLD";
export type Stock = { titanium: number; silicate: number; isotope: number };
export type Opposition = {
  defenders: Counts;
  defenseLevel: number;
  shieldLevel: number;
  stock?: Stock;
};
export type WaveResult = {
  nightDefense?: boolean;
  attackerWon: boolean;
  draw: boolean;
  skipped?: boolean;
  totalAttackerOffense: number;
  totalDefenderDefense: number;
  attackerRemaining: Counts;
  defenderRemaining: Counts;
  occupation: number;
  cargo: number;
};
export type Prediction = WaveResult & {
  profit?: number;
  projectedDefenders?: Counts;
  endedBeforeArrival?: boolean;
  loot?: Stock;
  raid?: { profit: number; replacement: number; salvage: number; field?: number };
  siege?: {
    failing: boolean;
    estimatedMinutesRemaining: number;
    damage: number;
    afterVolley: number;
  };
  suggestion?: Counts;
  waves?: WaveResult[];
};

export const sum = (ships: Counts) => Object.values(ships).reduce((a, b) => a + b, 0);
export const counts = (units: { type: string; count: number }[]) => {
  const values: Counts = {};
  for (const { type, count } of units) {
    if (count > 0) values[type] = (values[type] ?? 0) + count;
  }
  return values;
};

export function deployable(type: string, mission: string | null, specs: Specs) {
  return specs[type]?.offense > 0 || (mission === "CONQUER" && type === "COLONY_SHIP");
}

// Never interpret a missing scan section as a known empty garrison. Different
// sections may come from different scan attempts, even on an intercepted scan.
export function readIntel(intel?: Intel) {
  function seen(key: string) {
    return intel?.times?.[key] ?? intel?.createdAt;
  }
  function level(type: string) {
    return intel?.buildings?.find((b) => b.type === type)?.level ?? 0;
  }
  const r = intel?.resources;
  const opposition: Opposition = {
    defenders: counts(intel?.shipsOnPlanet ?? []),
    defenseLevel: level("PLANETARY_DEFENSE"),
    shieldLevel: level("SHIELD_GENERATOR"),
    stock: r && { titanium: r.titanium, silicate: r.silicate, isotope: r.isotope },
  };
  return {
    opposition,
    garrison: intel?.shipsOnPlanet && seen("shipsOnPlanet"),
    defenses: intel?.buildings && seen("buildings"),
    stocks: r && seen("resources"),
  };
}
