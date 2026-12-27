import { planetImage } from "@/lib/planets";
import { useGame } from "@/context/GameContext";
import { ChevronDown } from "lucide-react";

export function PlanetSelector() {
  const { user, selectedPlanet, selectPlanet } = useGame();
  return (
    <label className="planet-picker">
      <img src={planetImage(selectedPlanet?.planetType)} alt="" width="34" />
      <select
        aria-label="Active planet"
        value={selectedPlanet?.id || ""}
        onChange={(e) => selectPlanet(e.target.value)}
      >
        {!selectedPlanet && <option value="">No planet</option>}
        {user?.planets.map((planet) => (
          <option key={planet.id} value={planet.id}>
            {planet.name}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  );
}
