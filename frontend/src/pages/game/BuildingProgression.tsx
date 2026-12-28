import { buildingArt, buildingMilestones, buildingStage } from "@/lib/buildingArt";
import "./buildingProgression.css";

export function BuildingProgression({
  type,
  name,
  level,
  maxLevel,
}: {
  type: string;
  name: string;
  level: number;
  maxLevel: number;
}) {
  const stage = buildingStage(level);
  return (
    <ol className="building-stages" aria-label={name + " appearance by level"}>
      {buildingMilestones.map((start, index) => {
        if (start > maxLevel) return null;
        const end = Math.min(maxLevel, (buildingMilestones[index + 1] ?? maxLevel + 1) - 1);
        return (
          <li key={start} aria-current={index + 1 === stage ? "step" : undefined}>
            <img src={buildingArt(type, start)} alt={name + " at level " + start} />
            <span>
              Lv. {start}
              {end > start && "–" + end}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
