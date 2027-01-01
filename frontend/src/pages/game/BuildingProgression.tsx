import type { CSSProperties } from "react";
import { ModelImage } from "@/components/game/ModelImage";
import { ModelViewer } from "@/components/game/ModelViewer";
import { buildingArt, buildingMilestones } from "@/lib/buildingArt";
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
  const levels = buildingMilestones(type).filter((start) => start <= maxLevel);
  const models = levels.map((start, index) => {
    const end = (levels[index + 1] ?? maxLevel + 1) - 1;
    const range = start + (end > start ? "–" + end : "");
    return {
      start,
      range,
      name: name + " · Lv. " + range,
      current: level >= start && level <= end,
      src: buildingArt(type, start),
    };
  });

  return (
    <ModelViewer models={models}>
      {(inspect) => (
        <ol
          className="building-stages"
          aria-label={name + " appearance by level"}
          style={{ "--stages": models.length } as CSSProperties}
        >
          {models.map((model, index) => (
            <li key={model.start} aria-current={model.current ? "step" : undefined}>
              <button
                type="button"
                aria-label={"Inspect " + model.name}
                aria-haspopup="dialog"
                onClick={() => inspect(index)}
              >
                <ModelImage src={model.src} alt="" />
                <span>Lv. {model.range}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </ModelViewer>
  );
}
