import { useQueueFinish } from "./useQueueFinish";
import WikiLink from "@/wiki/WikiLink";
import { useEffect, useState, useCallback, useRef } from "react";
import { formatNumber, formatTime } from "@/lib/utils";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { OrderRow, stock } from "@/components/game/Orders";
import { buildingArt, buildingSlug } from "@/lib/buildingArt";

type QueueUnlock = {
  id: string;
  name: string;
  costFlux: number;
  finishedAt: string | null;
};

type GovernmentBonus = {
  level: number;
  reduction: number;
  nextReduction: number;
};

type BuildingConfig = {
  name: string;
  level: number;
  targetLevel: number;
  cost: Record<string, number>;
  production: number;
  maxLevel: number;
  productionIncrease: number;
  buildTimeInSeconds: number;
  baseSeconds: number;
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
  const [government, setGovernment] = useState<GovernmentBonus>();
  const [maxQueue, setMaxQueue] = useState(1);
  const [unlock, setUnlock] = useState<QueueUnlock | null>(null);
  const [queue, setQueue] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [balanceTime, setBalanceTime] = useState(Date.now());
  useEffect(() => setBalanceTime(Date.now()), [selectedPlanet]);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const prevPlanetId = useRef<string | null>(null);

  const fetchBuildings = useCallback(async () => {
    if (!selectedPlanet?.id) return;
    try {
      const { data } = await api.get(`/buildings/buildings?planetId=${selectedPlanet.id}`);
      setNow(Date.now());
      setAvailableBuildings(data.data.available);
      setQueue(data.data.queue);
      setGovernment(data.data.government);
      setMaxQueue(data.data.maxBuildQueue ?? 1);
      setUnlock(data.data.queueUnlock ?? null);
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
  }, [selectedPlanet?.id, user?.researchedNodes?.length, fetchBuildings]);

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useQueueFinish(fetchBuildings, queue[0]?.finishedAt, unlock?.finishedAt);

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
  const waiting = Math.max(0, queue.length - 1);
  const unlockSeconds = unlock?.finishedAt ? Math.ceil((Date.parse(unlock.finishedAt) - now) / 1000) : null;

  return (
    <div className="orders">
      <div className="order-title">
        <h1 className="flex items-center gap-2">Buildings<WikiLink topic="buildings"/></h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {queue.length ? "1 active" : "Idle"}
            {(maxQueue > 1 || waiting > 0) && (
              <> · {waiting}{waiting < maxQueue && `/${maxQueue - 1}`} waiting</>
            )}
          </span>
          {government && government.reduction > 0 && (
            <Link className="text-sm text-chart-4 hover:underline" to="/wiki/government-building">
              {government.level > availableBuildings.GOVERNMENT_BUILDING?.level ? "After queue · " : ""}
              Government Lv. {government.level} · −{government.reduction}% build time
            </Link>
          )}
          {unlock && (
            <Link
              className="text-sm text-primary hover:underline"
              to="/techtree"
              state={{ reviewNodeId: unlock.id }}
            >
              {unlockSeconds !== null
                ? unlockSeconds > 0
                  ? `+1 slot in ${formatTime(unlockSeconds)}`
                  : "Unlocking slot…"
                : `${unlock.name} · ${unlock.costFlux} Flux`}
            </Link>
          )}
        </div>
      </div>
      {queue.length > 0 && (
        <ol className="construction">
          {queue.map((item, index) => {
            const finish = Date.parse(item.finishedAt);
            const left = Math.max(0, Math.ceil((finish - now) / 1000));
            return (
              <li key={item.id}>
                <strong>
                  <Link className="hover:text-primary" to={"/wiki/" + buildingSlug(item.buildingType)}>{availableBuildings[item.buildingType]?.name || item.buildingType}</Link> · Lv.{" "}
                  {item.targetLevel}
                </strong>
                <div className="flex justify-between gap-2 text-sm text-muted-foreground my-1">
                  <span>{index ? "Waiting" : left ? formatTime(left) : "Finishing…"}</span>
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
                config.cost[key] > selectedPlanet.storageCapacity - (selectedPlanet.marketRoom?.[key] ?? 0) ||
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
                ? maxQueue === 1 ? "Builder busy" : "Queue full"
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
              wikiPath={"/wiki/" + buildingSlug(type)}
              cost={config.cost}
              balance={balance}
              duration={config.buildTimeInSeconds}
              baseDuration={config.baseSeconds}
              subtitle={
                <>
                  Level {level}
                  {queued > 0 && ` (+${queued})`}
                  {type === "GOVERNMENT_BUILDING" && government && targetLevel <= maxLevel && (
                    <span className="text-chart-4"> · Next −{government.nextReduction}% build time</span>
                  )}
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
                  <Link to="/techtree" state={{ reviewNodeId: missingTech[0] }}>Research</Link>
                ) : (
                  <button disabled={!!blocked || isUpgrading} onClick={() => handleUpgrade(type)}>
                    {blocked || (queue.length ? `Queue · ${targetLevel}` : targetLevel === 1 ? "Build" : `Upgrade · ${targetLevel}`)}
                  </button>
                )
              }
            />
          );
        })}
      </section>
    </div>
  );
}
