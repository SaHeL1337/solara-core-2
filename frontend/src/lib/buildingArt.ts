// Art follows the last completed level. Both views use the same milestones,
// including when the building has more upgrades waiting in the queue.
export const buildingMilestones = [1, 5, 10, 20] as const;

export function buildingStage(level: number) {
  return buildingMilestones.filter((start) => level >= start).length;
}

export function buildingArt(type: string, level: number) {
  // An unbuilt entry in the construction list previews the starter model.
  const stage = Math.max(1, buildingStage(level));
  return `/buildings/stages/${type.toLowerCase()}-${stage}.webp`;
}

export function buildingSlug(type: string) {
  return type.toLowerCase().replaceAll("_", "-");
}
