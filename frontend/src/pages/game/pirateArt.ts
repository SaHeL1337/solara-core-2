// Silhouette follows the same full-loot Fighter count as the tactical badge.
export function pirateArt(fighters = 0) {
  return fighters >= 100 ? "pirate-fortress" : fighters >= 10 ? "pirate-base" : "pirate";
}
