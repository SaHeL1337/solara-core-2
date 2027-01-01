import { ModelImage } from "@/components/game/ModelImage";
import { useGame } from "@/context/GameContext";
import { Link } from "react-router-dom";
import { buildingArt } from "@/lib/buildingArt";
import { formatNumber as fmt, formatTime } from "@/lib/utils";
import type { HubCapacity } from "./activityTypes";
import "./freight.css";

// Keep the panel in place while switching tabs. A custom transport origin
// must wait for its own quote instead of showing the selected planet's cargo.
export function SelectedCargo({ now, planetId }: { now: number; planetId?: string }) {
  const { selectedPlanet, user } = useGame();
  if (!selectedPlanet?.trading || (planetId && planetId !== selectedPlanet.id)) return null;
  return (
    <CargoSummary
      hub={{
        ...selectedPlanet.trading,
        fastFreight: user?.researchedNodes.some((t) => t.nodeId === "FAST_FREIGHT"),
        siege: selectedPlanet.conquest?.isActive,
      }}
      name={selectedPlanet.name}
      now={now}
    />
  );
}

export function CargoSummary({
  hub,
  name,
  now,
}: {
  hub: HubCapacity & { fastFreight?: boolean; siege?: boolean };
  name: string;
  now: number;
}) {
  const { level, free, limit, marketCargo, firstReturn } = hub;
  const transport = limit - free - marketCargo;
  const remaining = firstReturn ? Math.ceil((Date.parse(firstReturn) - now) / 1000) : null;
  return (
    <section className="well cargo-summary" aria-label="Trading Hub">
      <div className="cargo-port">
        <ModelImage src={buildingArt("TRADING_HUB", level)} alt="" />
        <div>
          <h2>{name}</h2>
          <small>
            {level ? "Trading Hub · Level " + level : "No Trading Hub"}
            {hub.fastFreight && " · High-Speed Freight"}
            {hub.siege && <span className="fr-warn"> · Under siege</span>}
          </small>
        </div>
      </div>
      {!level ? (
        <Link className="control" to="/buildings#TRADING_HUB">
          Build Trading Hub
        </Link>
      ) : (
        <div>
          <div className="fr-line">
            <strong>
              <b>{fmt(free)}</b> / {fmt(limit)} cargo free
            </strong>
            {remaining !== null && (
              <small>
                {remaining > 0 ? "Next return in " + formatTime(remaining) : "Updating cargo…"}
              </small>
            )}
          </div>
          <div className="cargo-bar" aria-hidden="true">
            <i style={{ flexGrow: free }} />
            <i className="cargo-market" style={{ flexGrow: marketCargo }} />
            <i className="cargo-transport" style={{ flexGrow: transport }} />
          </div>
          <div className="cargo-key">
            <span className="cargo-market">
              Market <strong>{fmt(marketCargo)}</strong>
            </span>
            <span className="cargo-transport">
              Transport <strong>{fmt(transport)}</strong>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
