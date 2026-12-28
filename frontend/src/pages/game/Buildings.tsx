import WikiLink from "@/wiki/WikiLink";
import { useEffect, useState, useCallback, useRef } from "react";
import { formatNumber, formatTime } from "@/lib/utils";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { OrderRow, stock } from "@/components/game/Orders";
import { buildingArt } from "@/lib/buildingArt";
import { BuildingProgression } from "./BuildingProgression";

type BuildingConfig = {
  name: string;
  description: string;
  level: number;
  targetLevel: number;
  cost: Record<string, number>;
  production: number;
  maxLevel: number;
  productionIncrease: number;
  buildTimeInSeconds: number;
  missingTech?: string[];
};

type APIBuildingMapping = Record<string, BuildingConfig>;

const getFinishTimeString = (finishTimeMs: number) => {
  const finishDate = new Date(finishTimeMs);
  const now = new Date();
  const isSameDay =
    finishDate.getDate() === now.getDate() &&
    finishDate.getMonth() === now.getMonth() &&
    finishDate.getFullYear() === now.getFullYear();

  const timeStr = finishDate.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  if (!isSameDay) {
    const dateStr = finishDate.toLocaleDateString([], {
      month: "short",
      day: "numeric",
    });
    return `${dateStr} ${timeStr}`;
  }
  return timeStr;
};

export default function Buildings() {
  const { selectedPlanet, refreshUser, user } = useGame();
  const [availableBuildings, setAvailableBuildings] = useState<APIBuildingMapping>({});
  const [maxQueue, setMaxQueue] = useState(3);
  const [queue, setQueue] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [balanceTime, setBalanceTime] = useState(Date.now());
  useEffect(() => setBalanceTime(Date.now()), [selectedPlanet]);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const prevPlanetId = useRef<string | null>(null);
  const lastFetchTriggerRef = useRef<number>(0);

  const fetchBuildings = useCallback(async () => {
    if (!selectedPlanet?.id) return;
    try {
      const { data } = await api.get(`/buildings/buildings?planetId=${selectedPlanet.id}`);
      setAvailableBuildings(data.data.available);
      setQueue(data.data.queue);
      setMaxQueue(data.data.maxBuildQueue ?? 3);
    } catch (err) {
      console.error("Failed to fetch buildings", err);
    }
  }, [selectedPlanet?.id]);

  useEffect(() => {
    const loadData = async () => {
      // Only show the loading screen if we actually changed planets
      if (prevPlanetId.current !== selectedPlanet?.id) {
        setIsLoading(true);
        setAvailableBuildings({});
      }

      await fetchBuildings();

      setIsLoading(false);
      if (selectedPlanet?.id) {
        prevPlanetId.current = selectedPlanet.id;
      }
    };
    if (selectedPlanet) {
      loadData();
    }
  }, [selectedPlanet?.id, fetchBuildings]);

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (queue.length > 0 && queue[0].startedAt) {
      const q = queue[0];
      const start = new Date(q.startedAt).getTime();
      const elapsedSec = Math.floor((now - start) / 1000);

      if (elapsedSec === q.durationSec || (elapsedSec > q.durationSec && elapsedSec % 5 === 0)) {
        if (lastFetchTriggerRef.current !== elapsedSec) {
          lastFetchTriggerRef.current = elapsedSec;
          fetchBuildings();
          refreshUser();
        }
      }
    }
  }, [now, queue, fetchBuildings, refreshUser]);

  const handleUpgrade = async (type: string) => {
    if (!selectedPlanet || isUpgrading || queue.length >= maxQueue) return;
    setIsUpgrading(true);
    try {
      await api.post("/buildings/queue", {
        planetId: selectedPlanet.id,
        buildingType: type,
      });
      await fetchBuildings();
      await refreshUser();
    } catch {
      toast.error("Could not start construction. Check your resources and queue.");
    } finally {
      setIsUpgrading(false);
    }
  };

  if (!selectedPlanet) {
    return <div className="p-4 text-foreground">Select a planet to view buildings.</div>;
  }

  if (isLoading) {
    return <div className="p-4 text-foreground">Loading buildings...</div>;
  }

  const balance = stock(selectedPlanet, user?.flux ?? 0, Math.max(0, now - balanceTime) / 1000);
  const started = queue[0]?.startedAt ? Date.parse(queue[0].startedAt) : now;

  return (
    <div className="orders">
      <div className="order-title">
        <h1>Buildings<WikiLink topic="buildings"/></h1>
        <span>Construction queue · {queue.length}/{maxQueue}</span>
      </div>
      {queue.length > 0 && (
        <ol className="construction">
          {queue.map((item, index) => {
            const finish =
              started + queue.slice(0, index + 1).reduce((sum, q) => sum + q.durationSec * 1000, 0);
            const left = Math.max(0, Math.ceil((finish - now) / 1000));
            return (
              <li key={item.id}>
                <strong>
                  {availableBuildings[item.buildingType]?.name || item.buildingType} · Lv.{" "}
                  {item.targetLevel}
                </strong>
                <div className="flex justify-between gap-2 text-sm text-muted-foreground my-1">
                  <span>{index ? "Waiting" : formatTime(left)}</span>
                  <span>Ends {getFinishTimeString(finish)}</span>
                </div>
                {!index && (
                  <div className="bg-border h-1">
                    <div
                      className="bg-primary h-full"
                      style={{
                        width: Math.max(0, 100 - (left * 100) / Math.max(1, item.durationSec)) + "%",
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <section className="order-list buildings" aria-label="Buildings">
        {Object.entries(availableBuildings).map(([type, config]) => {
          const { level, targetLevel, maxLevel, productionIncrease, missingTech = [] } = config;
          const queued = targetLevel - level - 1;
          const deficits = (Object.keys(balance) as (keyof typeof balance)[]).filter(
            (key) => config.cost[key] > balance[key],
          );
          const wait = Math.max(
            0,
            ...deficits.map((key) => {
              if (
                key === "population" ||
                key === "flux" ||
                config.cost[key] > selectedPlanet.storageCapacity ||
                selectedPlanet.production[key] <= 0
              )
                return Infinity;
              return ((config.cost[key] - balance[key]) * 3600) / selectedPlanet.production[key];
            }),
          );
          const blocked =
            targetLevel > maxLevel
              ? "Max level"
              : queue.length >= maxQueue
                ? "Queue full"
                : wait === Infinity
                  ? "Need resources"
                  : wait > 0
                    ? formatTime(Math.ceil(wait))
                    : "";
          const unit =
            type === "STORAGE"
              ? " capacity"
              : type === "HOUSING_BLOCK"
                ? " population"
                : type === "PLANETARY_DEFENSE"
                  ? " defense"
                  : "/h";
          return (
            <OrderRow
              key={type}
              anchor={type}
              name={config.name}
              image={buildingArt(type, level)}
              detailArt={
                <BuildingProgression type={type} name={config.name} level={level} maxLevel={maxLevel} />
              }
              cost={config.cost}
              balance={balance}
              duration={config.buildTimeInSeconds}
              subtitle={
                <>
                  Level {level}
                  {queued > 0 && ` (+${queued})`}
                  {productionIncrease > 0 && targetLevel <= maxLevel && (
                    <span className="text-chart-4">
                      {" "}
                      · +{formatNumber(productionIncrease)}
                      {unit}
                    </span>
                  )}
                </>
              }
              controls={
                missingTech.length ? (
                  <Link to="/techtree">Research</Link>
                ) : (
                  <button disabled={!!blocked || isUpgrading} onClick={() => handleUpgrade(type)}>
                    {blocked || (targetLevel === 1 ? "Build" : `Upgrade · ${targetLevel}`)}
                  </button>
                )
              }
              details={
                <>
                  <p>
                    {type === "SHIELD_GENERATOR" ? (
                      <>The lights show generator level {level} of {maxLevel}. The generator currently has no combat effect.</>
                    ) : (
                      <>{config.description} · Level {level} of {maxLevel}</>
                    )}
                  </p>
                  {missingTech.length > 0 && (
                    <span className="text-primary">
                      Requires {missingTech.map((t) => t.replaceAll("_", " ")).join(", ")}
                    </span>
                  )}
                  {deficits.map((key) => (
                    <span className="text-red-400" key={key}>
                      Short {formatNumber(Math.ceil(config.cost[key] - balance[key]))} {key}
                    </span>
                  ))}
                </>
              }
            />
          );
        })}
      </section>
    </div>
  );
}
