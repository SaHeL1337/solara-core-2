const planetImages = {
  OCEAN: "planet_1",
  VOLCANIC: "planet_2",
  ICE: "planet_3",
  RINGED: "planet_4",
  VERDANT: "planet_5",
  BANDED: "colony",
} as const;

export type PlanetType = keyof typeof planetImages;

export function planetArt(type?: PlanetType) {
  return planetImages[type ?? "BANDED"];
}

export function planetImage(type?: PlanetType) {
  return "/assets/map/" + planetArt(type) + ".svg";
}

export const ownershipLabels = {
  own: "Your colony",
  other: "Other player",
  empty: "Uninhabited",
} as const;

export type Ownership = keyof typeof ownershipLabels;

export function ownership(owner?: string, playerId?: string): Ownership {
  if (!owner || owner === "SYSTEM") return "empty";
  return owner === playerId ? "own" : "other";
}
