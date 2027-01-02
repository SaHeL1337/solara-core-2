import { ModelImage } from "@/components/game/ModelImage";
import { useColonyPlan } from "./useColonyPlan";
import { useQueueFinish } from "./useQueueFinish";
import WikiLink from "@/wiki/WikiLink";
import { useEffect, useLayoutEffect, useState, useCallback, useRef } from "react";
import { formatNumber, formatTime } from "@/lib/utils";
import { hasPlanning, useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { Link } from "react-router-dom";
import { OrderRow, stock } from "@/components/game/Orders";
import { buildingArt, buildingSlug } from "@/lib/buildingArt";

type Guidance = {
  direct: string | null;
  assigned: string | null;
  next: string | null;
  autoBuild: boolean;
};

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
  const { saving, assign } = useColonyPlan();
  const [guide, setGuide] = useState<Guidance>();
  const request = useRef(0);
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

  // A queue can grow or disappear above the viewport. Keep the first visible
  // building in place even in browsers without native scroll anchoring.
  const list = useRef<HTMLElement>(null);
  const anchor = useRef<{ row: Element; top: number } | null>(null);
  useLayoutEffect(() => {
    const saved = anchor.current;
    anchor.current = null;
    const pane = list.current?.closest(".game-space");
    if (pane && saved?.row.isConnected) {
      const shift = saved.row.getBoundingClientRect().top - saved.top;
      if (Math.abs(shift) >= 1) pane.scrollTop += shift;
    }
  }, [availableBuildings]);

  const fetchBuildings = useCallback(async () => {
    if (!selectedPlanet?.id || selectedPlanet.id !== prevPlanetId.current) return;
    const token = ++request.current;
    try {
      const { data } = await api.get(`/buildings/buildings?planetId=${selectedPlanet.id}`);
      if (token !== request.current || selectedPlanet.id !== prevPlanetId.current) return;
      setGuide(data.data.guidance);
      const pane = list.current?.closest(".game-space");
      if (pane && list.current) {
        const top = pane.getBoundingClientRect().top;
        if (list.current.getBoundingClientRect().top <= top) {
          const row = Array.from(list.current.children).find(el => el.getBoundingClientRect().bottom > top);
          if (row) anchor.current = { row, top: row.getBoundingClientRect().top };
        }
      }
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

  // Refresh for orders placed by automation or another tab without polling
  // all building costs whenever the stockpile changes.
  const queueKey = selectedPlanet?.queue?.map(q => q.id).join(",");
  useEffect(() => {
    let current = true;
    const loadData = async () => {
      // Only show the loading screen if we actually changed planets
      if (selectedPlanet && prevPlanetId.current !== selectedPlanet.id) {
        prevPlanetId.current = selectedPlanet.id;
        setGuide(undefined);
        setIsLoading(true);
        setAvailableBuildings({});
      }

      await fetchBuildings();

      if (current) setIsLoading(false);
    };
    if (selectedPlanet) {
      loadData();
    }
    return () => { current = false; };
  }, [selectedPlanet?.id, selectedPlanet?.planId, selectedPlanet?.autoBuild, queueKey, user?.researchedNodes?.length, user?.templates, fetchBuildings]);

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
    } catch {
      // The API client reports failures. Reconcile the queue in case the
      // request reached the server but the response never reached the phone.
    } finally {
      await Promise.all([fetchBuildings(), refreshUser()]);
      setIsUpgrading(false);
    }
  };

  if (!selectedPlanet) {
    return <div className="p-4 text-foreground">Select a planet to view buildings.</div>;
  }

  if (isLoading) {
    return <div className="p-4 text-foreground">Loading buildings...</div>;
  }

  const plan = user?.templates.find(t => t.id === guide?.assigned);
  const suggested = guide?.next;
  const next = suggested && availableBuildings[suggested];
  const balance = stock(selectedPlanet, user?.flux ?? 0, Math.max(0, now - balanceTime) / 1000);

  const unlockSeconds = unlock?.finishedAt ? Math.ceil((Date.parse(unlock.finishedAt) - now) / 1000) : null;

  return (
    <div className="orders">
      <div className="order-title">
        <h1 className="flex items-center gap-2">Buildings<WikiLink topic="buildings"/></h1>
        <div className="build-slots">
          <span title="Includes the active build and all waiting upgrades">
            Queue <strong>{queue.length}/{maxQueue}</strong>
          </span>
          {unlock && (
            <Link to="/techtree" state={{ reviewNodeId: unlock.id }}
              title={unlock.name + " · " + unlock.costFlux + " Flux"}>
              {unlockSeconds !== null
                ? unlockSeconds > 0 ? "+1 slot in " + formatTime(unlockSeconds) : "Unlocking slot…"
                : "Extend queue"} ↗
            </Link>
          )}
        </div>
      </div>
      {hasPlanning(user) && guide && (
        <div className="build-plan">
          <div>
            <Link to="/templates">Template</Link>
            <select aria-label="Colony template" value={guide.direct ?? ""}
              disabled={saving || isUpgrading}
              onChange={event => void assign(event.target.value || null)}>
              <option value="">
                {selectedPlanet.tags.length ? "Follow tags" : "No template"}
              </option>
              {user?.templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <span role="status">
            {plan && !guide.direct && <span>{plan.name} · </span>}
            {guide.autoBuild && <span>Auto · </span>}
            {next && suggested ? (
              <button onClick={() => {
                const row = document.getElementById(suggested);
                row?.scrollIntoView({ block: "center" });
                row?.focus({ preventScroll: true });
              }}>Next · {next.name} {next.targetLevel} ↓</button>
            ) : plan ? (queue.length ? "All steps built or queued" : "Construction complete") :
              <Link to="/templates">Compare plans →</Link>}
          </span>
        </div>
      )}
      {queue.length > 0 && (
        <ol className="construction">
          {queue.map((item, index) => {
            const finish = Date.parse(item.finishedAt);
            const left = Math.max(0, Math.ceil((finish - now) / 1000));
            return (
              <li key={item.id} title={"Ends " + getFinishTimeString(finish)}>
                <Link to={"/wiki/" + buildingSlug(item.buildingType)}>
                  <ModelImage
                    src={buildingArt(item.buildingType, item.targetLevel)}
                    width={48}
                    height={48}
                    alt=""
                  />
                  <span>{availableBuildings[item.buildingType]?.name || item.buildingType} · Lv. {item.targetLevel}</span>
                </Link>
                <time dateTime={item.finishedAt}>
                  {index ? "Ends " + getFinishTimeString(finish) : left ? formatTime(left) : "Finishing…"}
                </time>
                {!index && <span style={{
                  width: Math.max(0, Math.min(100, 100 - (finish - now) / (10 * Math.max(1, item.durationSec)))) + "%"
                }} />}
              </li>
            );
          })}
        </ol>
      )}
      <section ref={list} className="order-list buildings" aria-label="Buildings">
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
                  ? " siege damage · +1.5% garrison"
                  : type === "SHIELD_GENERATOR"
                  ? "% stock protected"
                  : "/h";
          return (
            <OrderRow
              key={type}
              anchor={type}
              suggested={suggested === type}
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
                  {type === "GOVERNMENT_BUILDING" && government && (
                    <span className="text-chart-4">
                      {" · "}−{government.reduction}%
                      {targetLevel <= maxLevel && " → −" + government.nextReduction + "%"} build time
                    </span>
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
