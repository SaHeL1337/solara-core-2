import type { PlanetType } from "@/lib/planets";
export interface Forecast {
  paused?: boolean;
  failing: boolean;
  colonizing: boolean;
  lastStand: boolean;
  damage: number;
  defenseLevel: number;
  defenseCarry: number;
  afterVolley: number;
  progress: number;
  nextChange: number;
  nextTickAt: string;
  serverTime: string;
  resolutionAt: string;
  minimumPopulation: number;
  totalHoldingPopulation: number;
}

export interface ActiveConquest extends Forecast {
  planetType?: PlanetType;
  id: string;
  spaceObjectId: string;
  name: string;
  type: string;
  x: number;
  y: number;
  initiatorId: string;
  initiatorName: string;
  ownerId?: string;
  ownerName?: string;
}

export function outcome(c: Forecast, wormhole: boolean) {
  return c.failing ? "Collapse" : c.colonizing ? "Settlement" : wormhole ? "Closure" : "Capture";
}

export function timeLeft(date: string, now: number) {
  const seconds = Math.ceil((Date.parse(date) - now) / 1000);
  if (seconds <= 0) return "Updating…";
  if (seconds >= 3600)
    return Math.floor(seconds / 3600) + "h " + Math.floor((seconds % 3600) / 60) + "m";
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function conquestRole(c: ActiveConquest, userId?: string) {
  if (c.ownerId && c.ownerId === userId) return "Under siege";
  if (c.initiatorId === userId) return c.colonizing ? "Your settlement" : "Your conquest";
  return "Supporting " + c.initiatorName;
}
