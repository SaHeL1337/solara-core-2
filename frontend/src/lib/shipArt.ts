import { modelAsset } from "./modelAsset";

export function shipArt(type: string, moving = false) {
  return modelAsset(`/ships/models/${type.toLowerCase()}.webp`, moving);
}

// Width in the 800-unit colony panorama. Exhaust and engine motion are
// rendered with the ship so bank angles, nozzles and shadows stay aligned.
export const launchWidth: Record<string, number> = {
  FIGHTER: 52,
  SENTINEL: 62,
  MINER: 58,
  SCANNER: 43,
  COLONY_SHIP: 78,
  BATTLESHIP: 76,
  BULWARK: 74,
  DREADNOUGHT: 85,
  EXCAVATOR: 72,
};
