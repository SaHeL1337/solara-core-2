import manifest from "./buildingModels.json";
import { modelAsset } from "./modelAsset";

// Each completed model's visible width as a fraction of its square frame.
// The renderer writes this alongside the images. Both the wiki and colony
// use these levels so the cap can fall between ten-level milestones.
const widths: Record<string, Record<number, number>> = manifest;
export function buildingMilestones(type: string) {
  return Object.keys(widths[type] ?? {}).map(Number);
}

export function buildingModel(type: string, level: number) {
  const starts = buildingMilestones(type);
  const stage = starts.filter((start) => level >= start).length;
  // Unbuilt entries preview the first model. A captured colony can also have
  // a higher level than the last available model.
  const start = starts[stage - 1] ?? 1;
  return { start, stage, width: widths[type]?.[start] ?? 1 };
}

export function buildingArt(type: string, level: number, moving = false) {
  const { start } = buildingModel(type, level);
  return modelAsset(`/buildings/models/${type.toLowerCase()}-${start}.webp`, moving);
}

export function buildingSlug(type: string) {
  return type.toLowerCase().replaceAll("_", "-");
}
