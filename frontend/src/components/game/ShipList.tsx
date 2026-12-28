import {shipArt} from "@/lib/shipArt";
import { Link } from "react-router-dom";
import { useState } from "react";
import { duration, formatNumber } from "@/lib/utils";
import { type Planet, useGame } from "@/context/GameContext";
import { OrderRow, stock } from "./Orders";

type ShipConfig = {
  name: string;
  description: string;
  cost: Record<string, number>;
  requirements: Record<string, number>;
  buildTimeInSeconds: number;
  distancePerSecond: number;
  offense: number;
  offenseType: "FIGHTER" | "BATTLESHIP";
  defVsFighter: number;
  defVsBattleship: number;
  allowedClasses: string[] | null;
  meetsRequirements: boolean;
  missingTech?: string[];
};

type ShipListProps = {
  selectedPlanet: Planet;
  availableShips: Record<string, ShipConfig>;
  currentShips?: any[];
  onQueueShips: (type: string, quantity: number) => void;
  isQueueing: boolean;
};

export default function ShipList({
  selectedPlanet,
  availableShips,
  currentShips = [],
  onQueueShips,
  isQueueing,
}: ShipListProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const handleQuantityChange = (type: string, val: string) => {
    const num = parseInt(val, 10);
    setQuantities((prev) => ({
      ...prev,
      [type]: isNaN(num) ? 0 : Math.max(0, num),
    }));
  };

  const getShipCount = (type: string) => {
    const ship = currentShips.find((s) => s.type === type);
    return ship ? ship.count : 0;
  };

  const { user } = useGame();
  const balance = stock(selectedPlanet, user?.flux ?? 0);
  return (
    <section className="order-list ships" aria-label="Ship designs">
      {Object.entries(availableShips).map(([type, config]) => {
        const qty = quantities[type] || 1;
        const limits = (Object.keys(balance) as (keyof typeof balance)[])
          .filter((key) => config.cost[key] > 0)
          .map((key) => Math.floor(balance[key] / config.cost[key]));
        const maxQty = limits.length ? Math.min(...limits) : 0;
        const locked = !config.meetsRequirements;
        const requirements = [
          ...Object.entries(config.requirements).map(([key, level]) => key + " Lv. " + level),
          ...(config.missingTech || []),
          ...(config.allowedClasses || []),
        ]
          .join(", ")
          .replaceAll("_", " ");
        return (
          <OrderRow
            key={type}
            name={config.name}
            image={shipArt(type)}
            subtitle={
              <>
                {formatNumber(getShipCount(type))} stationed{locked && " · Locked"}
              </>
            }
            cost={config.cost}
            quantity={qty}
            balance={balance}
            duration={config.buildTimeInSeconds}
            controls={
              locked ? (
                <span className="text-primary text-sm">{requirements || "Unavailable"}</span>
              ) : (
                <>
                  <input
                    aria-label={config.name + " quantity"}
                    type="number"
                    min={1}
                    placeholder="1"
                    value={quantities[type] || ""}
                    onChange={(e) => handleQuantityChange(type, e.target.value)}
                    disabled={isQueueing}
                  />
                  <button
                    onClick={() => handleQuantityChange(type, String(maxQty))}
                    disabled={isQueueing || !maxQty}
                  >
                    Max {formatNumber(maxQty)}
                  </button>
                  <button onClick={() => onQueueShips(type, qty)} disabled={isQueueing || qty > maxQty}>
                    Build
                  </button>
                </>
              )
            }
            details={
              <>
                <p>{config.description}</p>
                <span>12 ly one way · {duration(12 / config.distancePerSecond)}</span>
                {type === "SCANNER" && (
                  <Link className="text-primary" to="/wiki/scanning#counter-espionage">
                    Local scan resistance · {(5 + 2 * Math.sqrt(getShipCount(type))).toFixed(1)} →
                  </Link>
                )}
                <span>
                  Attack {config.offense} ({config.offenseType})
                </span>
                <span>Defense vs fighters {config.defVsFighter}</span>
                <span>Defense vs battleships {config.defVsBattleship}</span>
              </>
            }
          />
        );
      })}
    </section>
  );
}
