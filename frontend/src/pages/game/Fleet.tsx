import { miningDeadline } from "@/lib/miningForecast";
import { useMiningSite } from "./useMiningSite";
import { useUniverseTime } from "@/components/game/NightDefense";
import { isNight } from "@/lib/night";
import { RiftForecast, useRiftPlan } from "./RiftPlan";
import { ModelImage } from "@/components/game/ModelImage";
import { Expedition } from "./Expeditions";
import { useSurveySlots } from "./useSurveySlots";
import { Commander, confirmHostility } from "./Commander";
import { Planner } from "./empire/Planner";
import { License } from "./empire/shared";
import { BattleSimulator, PirateForecast, SiegePlanner } from "./SiegePlanner";
import { counts, deployable } from "./battlePlan";
import { shipArt } from "@/lib/shipArt";
import WikiLink from "@/wiki/WikiLink";
import { planetImage } from "@/lib/planets";
import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { hasPlanning, useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration, formatNumber } from "@/lib/utils";
import { Target, Pickaxe, Map as MapIcon, Send, Crown, Shield } from "lucide-react";
import "./sector.css";

type SpaceObjectTarget = {
  id: string;
  type: string;
  site?: import("./Frontier").FrontierSite;
  field?: { expiresAt: string | null };
  name: string;
  x: number;
  y: number;
  distance: number;
  owner?: string;
  protected?: boolean;
  commander?: { key: string; npc: boolean; name: string; planets: number };
  wormhole?: { isClosed: boolean };
  conquest?: { isActive: boolean; id?: string; initiatorId?: string };
};

type ShipInventory = {
  id: string;
  type: string;
  count: number;
};

export type Mission = "ATTACK" | "MINE" | "EXPLORE" | "CONQUER" | "HOLD" | "SUPPORT";

type MapOrder = {
  initialShips?: Record<string, number>;
  target: SpaceObjectTarget;
  mission: Mission;
  onSent: () => void;
};

export default function Fleet({ order }: { order?: MapOrder }) {
  const { selectedPlanet } = useGame();
  return <FleetForm key={selectedPlanet?.id} order={order} />;
}
function FleetForm({ order }: { order?: MapOrder }) {
  const { selectedPlanet, user, refreshUser } = useGame();
  const universeTime = useUniverseTime();
  const selectedPlanetId = selectedPlanet?.id;

  const [targetX, setTargetX] = useState<string>("");
  const [targetY, setTargetY] = useState<string>("");
  const [lookedUp, setTargetInfo] = useState<SpaceObjectTarget | null>(null);
  const targetInfo = order?.target ?? lookedUp;
  const miningId = targetInfo?.type === "asteroid" ? targetInfo.id : undefined;
  const [revision, refreshMining] = useState(0);
  const { site: miningSite, error: miningError } = useMiningSite(miningId, revision);
  const [isFetchingTarget, setIsFetchingTarget] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);

  const [missionType, setMissionType] = useState<Mission | null>(order?.mission ?? null);

  const [availableShips, setAvailableShips] = useState<Record<string, any>>({});
  const [currentShips, setCurrentShips] = useState<ShipInventory[]>([]);
  const [selectedShips, setSelectedShips] = useState<Record<string, number>>(
    order?.initialShips ?? {},
  );
  const [usingRecommendation, setUsingRecommendation] = useState(!!order);
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [dispatchSuccess, setDispatchSuccess] = useState(false);
  const [searchParams] = useSearchParams();

  const riftOrder = useRiftPlan(
    selectedPlanetId,
    targetInfo?.type === "wormhole" && !targetInfo.wormhole?.isClosed ? targetInfo.id : undefined,
    usingRecommendation,
    selectedShips,
  );
  const survey = targetInfo?.site?.kind === "SIGNAL";
  const next = targetInfo?.site?.reinforcement;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!next && !targetInfo?.site?.ends && !miningId) return;
    const timer = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [next, targetInfo?.site?.ends, miningId]);
  const needsSurvey = survey && !user?.researchedNodes.some((t) => t.nodeId === "PROSPECTING");
  const slots = useSurveySlots(survey && !needsSurvey ? targetInfo?.id : undefined);
  const embedded = !!order;
  useEffect(() => {
    if (embedded) return;
    setTargetX(searchParams.get("targetX") ?? "");
    setTargetY(searchParams.get("targetY") ?? "");
  }, [searchParams, embedded]);

  useEffect(() => {
    if (embedded) return;
    setUsingRecommendation(false);
    setTargetInfo(null);
    setMissionType(null);
    setTargetError(null);
    setDispatchError(null);
    setIsFetchingTarget(false);
    if (!selectedPlanetId || !targetX || !targetY) return;
    if (![targetX, targetY].every((value) => Number.isSafeInteger(+value))) {
      setTargetError("Use whole coordinates.");
      return;
    }
    const controller = new AbortController();
    setIsFetchingTarget(true);
    const handler = setTimeout(async () => {
      try {
        const { data } = await api.get(
          `/map/target?x=${+targetX}&y=${+targetY}&originPlanetId=${selectedPlanetId}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setTargetInfo(data.data);
        setSelectedShips({});
        const action = searchParams.get("action");
        if (
          searchParams.get("siege") &&
          targetX === searchParams.get("targetX") &&
          targetY === searchParams.get("targetY") &&
          data.data.conquest?.id !== searchParams.get("siege")
        ) {
          setTargetError("The siege has ended or changed. Choose new orders.");
          return;
        }
        if (data.data.type === "site") {
          setMissionType(data.data.site.kind === "PIRATE" ? "ATTACK" : "EXPLORE");
        } else if (data.data.type === "wormhole") {
          setUsingRecommendation(true);
          setMissionType("HOLD");
          setSelectedShips({});
        } else if (
          targetX === searchParams.get("targetX") &&
          targetY === searchParams.get("targetY") &&
          action
        )
          setMissionType(action as Mission);
        else if (data.data.type === "asteroid") {
          setSelectedShips({});
          setMissionType("MINE");
        } else if (data.data.type === "anomaly") setMissionType("EXPLORE");
      } catch (err: any) {
        if (!controller.signal.aborted)
          setTargetError(err.response?.data?.error || "Target not found");
      } finally {
        if (!controller.signal.aborted) setIsFetchingTarget(false);
      }
    }, 350);
    return () => {
      clearTimeout(handler);
      controller.abort();
    };
  }, [embedded, selectedPlanetId, targetX, targetY, searchParams]);

  useEffect(() => {
    if (embedded || !targetInfo?.protected || !selectedPlanetId) return;
    const controller = new AbortController();
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const { data } = await api.get("/map/target", {
          params: { x: targetInfo.x, y: targetInfo.y, originPlanetId: selectedPlanetId },
          signal: controller.signal,
        });
        if (!controller.signal.aborted && !data.data.protected) setTargetInfo(data.data);
      } catch {
        // Keep the last known protection state until the next successful check.
      }
    }, 30000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [embedded, selectedPlanetId, targetInfo]);

  const fetchShips = useCallback(async () => {
    if (!selectedPlanetId) return;
    try {
      const { data } = await api.get(`/ships/ships?planetId=${selectedPlanetId}`);
      setAvailableShips(data.data.available || {});
      const newShips: ShipInventory[] = data.data.current || [];
      setCurrentShips(newShips);

      // Clamp existing user selection to new ship counts without wiping selection
      setSelectedShips((prev) => {
        const next: Record<string, number> = {};
        for (const [type, qty] of Object.entries(prev)) {
          if (qty > 0) {
            const availCount = newShips.find((s) => s.type === type)?.count || 0;
            next[type] = Math.min(qty, availCount);
          }
        }
        return next;
      });
    } catch (err) {
      console.error("Failed fetching ships", err);
    }
  }, [selectedPlanetId]);

  useEffect(() => {
    fetchShips();
  }, [fetchShips]);

  const handleShipQuantity = (type: string, val: string) => {
    setUsingRecommendation(false);
    const num = parseInt(val, 10);
    const max = currentShips.find((s) => s.type === type)?.count || 0;
    setSelectedShips({
      ...picked,
      [type]: isNaN(num) ? 0 : Math.min(Math.max(0, num), max),
    });
  };

  const handleDispatch = async () => {
    if (!canSend || isDispatching) return;
    if (
      targetInfo?.type === "wormhole" &&
      riftOrder.plan?.destroyed &&
      !window.confirm("The forecast shows your entire fleet will be lost. Send anyway?")
    )
      return;
    if (!confirmHostility(user?.graceUntil, missionType, targetInfo?.owner)) return;
    setIsDispatching(true);
    setDispatchError(null);
    setDispatchSuccess(false);

    try {
      await api.post("/fleet/dispatch", {
        originId: selectedPlanet?.id || "",
        targetId: targetInfo?.id || "",
        missionType,
        expectedSiege: targetInfo?.conquest?.id ?? null,
        expectedNight: hostile && !neutral && (missionType === "ATTACK" || missionType === "CONQUER")
          ? isNight(universeTime + etaSeconds * 1000) : undefined,
        riftLossLimit: operation ? riftOrder.plan?.cost : undefined,
        expectedOutpost: pirate ? arrivalSite?.name : undefined,
        ships: Object.fromEntries(dispatchShips),
      });
      void refreshUser();
      if (order) {
        order.onSent();
        return;
      }
      setDispatchSuccess(true);
      setUsingRecommendation(false);
      setSelectedShips({});
      if (!miningId) fetchShips();
      setTimeout(() => setDispatchSuccess(false), 5000);
    } catch (err: any) {
      setDispatchError(err.response?.data?.error || "Dispatch failed");
    } finally {
      if (miningId) {
        refreshMining((n) => n + 1);
        void fetchShips();
      }
      if (survey) slots.reload();
      setIsDispatching(false);
    }
  };

  if (!selectedPlanet) {
    return <div className="p-4 text-muted-foreground">Select a planet to open fleet command.</div>;
  }

  const active = !!targetInfo?.conquest?.isActive;
  const neutral = targetInfo?.owner === "SYSTEM";
  const planning =
    targetInfo?.type === "planet" &&
    (missionType === "ATTACK" ||
      missionType === "CONQUER" ||
      missionType === "HOLD" ||
      missionType === "SUPPORT");
  const operation = targetInfo?.type === "wormhole";
  const pirate = targetInfo?.site?.kind === "PIRATE";
  const readyFighters = currentShips.find((s) => s.type === "FIGHTER")?.count ?? 0;
  const mining = targetInfo?.type === "asteroid";
  const choices = currentShips.filter(({ type, count }) => {
    if (count < 1) return false;
    if (survey) return type === "SCANNER";
    if (pirate) return availableShips[type]?.offense > 0;
    if (mining) return type === "MINER" || type === "EXCAVATOR";
    if (operation || planning) return deployable(type, missionType, availableShips);
    return true;
  });
  const fighterSeconds =
    targetInfo && availableShips.FIGHTER
      ? Math.ceil(
          Math.hypot(targetInfo.x - selectedPlanet.x, targetInfo.y - selectedPlanet.y) /
            availableShips.FIGHTER.distancePerSecond,
        )
      : 0;
  const atArrival = (seconds: number) =>
    next && Date.now() + seconds * 1000 >= Date.parse(next.at)
      ? { ...targetInfo!.site!, ...next }
      : targetInfo?.site;
  const suggested = pirate ? atArrival(fighterSeconds)?.suggestion : undefined;
  const recommendedFighters = Math.min(readyFighters, suggested ?? 0);
  const picked: Record<string, number> =
    operation && usingRecommendation
      ? (riftOrder.plan?.ships ?? {})
      : pirate && usingRecommendation && recommendedFighters
        ? { FIGHTER: recommendedFighters }
        : selectedShips;
  const dispatchShips = Object.entries(picked).filter(
    ([type, n]) => n > 0 && choices.some((ship) => ship.type === type && ship.count >= n),
  );
  const anyShipsSelected = dispatchShips.length > 0;
  const totalShipsSelected = dispatchShips.reduce((a, [, n]) => a + n, 0);
  const reinforcing = missionType === "HOLD" && targetInfo?.conquest?.isActive;
  let population = 0;
  let minSpeed = Infinity;
  for (const [type, qty] of dispatchShips) {
    const shipConfig = availableShips[type];
    if (shipConfig?.offense > 0) population += (shipConfig?.cost?.population ?? 0) * qty;
    const speed = shipConfig?.distancePerSecond;
    if (speed && speed < minSpeed) minSpeed = speed;
  }

  // The target label rounds distance. Flight times use the full coordinate distance.
  const etaSeconds =
    targetInfo && minSpeed !== Infinity
      ? Math.ceil(
          Math.hypot(targetInfo.x - selectedPlanet.x, targetInfo.y - selectedPlanet.y) / minSpeed,
        )
      : 0;
  const arrivalSite = atArrival(etaSeconds || fighterSeconds);
  const own = user?.planets.some((p) => p.id === targetInfo?.id);
  const hostile = targetInfo?.type === "planet";
  const safe = hostile && !own && targetInfo?.protected;
  const strength = dispatchShips.reduce(
    (sum, [type, n]) => sum + n * (availableShips[type]?.offense ?? 0),
    0,
  );
  const missions = [
    ["ATTACK", "Attack", Target, pirate || (hostile && !own && !safe && !active)],
    ["MINE", "Mine", Pickaxe, targetInfo?.type === "asteroid"],
    ["EXPLORE", "Explore", MapIcon, survey || targetInfo?.type === "anomaly"],
    [
      "CONQUER",
      neutral ? "Colonize" : "Conquer",
      Crown,
      hostile && !own && !safe && !targetInfo?.conquest?.isActive,
    ],
    [
      "HOLD",
      operation ? "Join operation" : "Reinforce attacker",
      Shield,
      operation || (hostile && active && !own && !safe),
    ],
    [
      "SUPPORT",
      active ? (own ? "Break siege" : "Support defender") : "Guard · 30 min",
      Shield,
      hostile &&
        targetInfo?.id !== selectedPlanet.id &&
        (own || (active && targetInfo?.conquest?.initiatorId !== user?.id)),
    ],
  ] as const;
  const validMission = missions.find(
    ([key, , , enabled]) => key === missionType && enabled && !targetInfo?.wormhole?.isClosed,
  );
  const needsColonyShip =
    validMission &&
    missionType === "CONQUER" &&
    targetInfo?.type === "planet" &&
    selectedShips.COLONY_SHIP !== 1;
  const expiry = targetInfo?.field?.expiresAt ?? targetInfo?.site?.ends;
  const left = expiry ? (Date.parse(expiry) - Date.now()) / 1000 : Infinity;
  const field = miningSite?.field;
  const miningReason = field && anyShipsSelected
    ? miningDeadline(field.expiresAt, field.depletion, Date.now() + etaSeconds * 1000)
    : "";
  const tooLate = mining ? !!miningReason : etaSeconds >= left;
  const dispatchReason = !validMission
    ? "Select an available mission."
    : mining && (miningError || field?.depletedAt)
      ? "Field unavailable."
      : mining && !field
        ? "Checking field…"
        : miningReason
          ? miningReason
          : needsSurvey
            ? "Research Prospecting first."
            : survey && slots.blocked
              ? slots.label
              : tooLate
                ? left <= 0
                  ? "Site expired."
                  : "Too late · " +
                    duration(etaSeconds) +
                    " flight, only " +
                    duration(left) +
                    " left. Try a closer planet."
                : missionType === "CONQUER" && user?.licenses?.free === 0
                  ? "No free colony license."
                  : needsColonyShip
                    ? "Select one Colony Ship."
                    : !anyShipsSelected
                      ? "Select ships to dispatch."
                      : missionType === "CONQUER" && !neutral && population < 10
                        ? "Escort strength " + population + " / 10 required."
                        : "";

  const canSend =
    !!targetInfo &&
    !dispatchReason &&
    (!operation ||
      (!!riftOrder.plan &&
        !riftOrder.plan.late &&
        dispatchShips.length === Object.keys(riftOrder.plan.ships).length));

  return (
    <div className={order ? "space-y-4" : "command armada"}>
      {order ? (
        <div className="mission-route">
          <strong>
            {selectedPlanet.name} → {order.target.name}
          </strong>
          <span>
            [{order.target.x}, {order.target.y}] · {order.target.distance.toFixed(1)} ly
          </span>
        </div>
      ) : (
        <>
          <header className="page-title">
            <h1>
              Fleet
              <WikiLink topic="fleet" />
            </h1>
            <nav className="flex-wrap">
              <BattleSimulator config={availableShips} inventory={counts(currentShips)} />
              <Link to="/map">
                <MapIcon /> Choose on map
              </Link>
            </nav>
          </header>
          <section className="well plot">
            <div className="origin">
              <img src={planetImage(selectedPlanet.planetType)} alt="" />
              <div>
                <small>
                  From [{selectedPlanet.x}, {selectedPlanet.y}]
                </small>
                <h2>{selectedPlanet.name}</h2>
              </div>
            </div>
            <div className="destination">
              <div className="axes">
                <label>
                  X
                  <input
                    type="number"
                    placeholder="—"
                    value={targetX}
                    onChange={(e) => setTargetX(e.target.value)}
                  />
                </label>
                <label>
                  Y
                  <input
                    type="number"
                    placeholder="—"
                    value={targetY}
                    onChange={(e) => setTargetY(e.target.value)}
                  />
                </label>
              </div>
              <div aria-live="polite">
                {isFetchingTarget ? (
                  "Locating…"
                ) : targetError ? (
                  <span className="warn">{targetError}</span>
                ) : targetInfo ? (
                  <>
                    <strong>{targetInfo.name}</strong>
                    <small>
                      {targetInfo.commander ? (
                        <Commander profile={targetInfo.commander} />
                      ) : targetInfo.wormhole?.isClosed ? (
                        "Closed"
                      ) : (
                        operation ? "rift" : targetInfo.type
                      )}{" "}
                      · {targetInfo.distance} ly
                    </small>
                  </>
                ) : (
                  "Enter target coordinates"
                )}
              </div>
            </div>
            {safe && (
              <Link
                className="flex items-center gap-2 text-muted-foreground"
                to="/wiki/map#attack-protection"
              >
                <Shield /> This commander has attack protection.
              </Link>
            )}
            <div className="missions">
              {missions
                .filter(([, , , enabled]) => !targetInfo || enabled)
                .map(([key, label, Icon, enabled]) => (
                  <button
                    key={key}
                    disabled={!enabled || targetInfo?.wormhole?.isClosed}
                    aria-pressed={validMission?.[0] === key}
                    onClick={() => {
                      setUsingRecommendation(false);
                      setSelectedShips({});
                      setMissionType(key);
                    }}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
            </div>
          </section>
        </>
      )}
      {targetInfo?.type === "anomaly" ? (
        <div className="well p-4">
          <Expedition
            key={targetInfo.id}
            target={targetInfo.id}
            onSent={order?.onSent ?? fetchShips}
          />
        </div>
      ) : (
        <>
          <section
            className={order ? "bg-card border border-border p-4 flex flex-col" : "well hangar"}
          >
            <h2 className={order ? "text-[13px] font-bold text-primary mb-3" : ""}>
              {order ? "Choose ships" : "Stationed ships"}
              {!order && (
                <button
                  onClick={() => {
                    setUsingRecommendation(false);
                    setSelectedShips({});
                  }}
                  disabled={!anyShipsSelected}
                >
                  Clear selection
                </button>
              )}
            </h2>
            {operation && choices.length > 0 && (
              <RiftForecast
                reason={riftOrder.reason}
                plan={riftOrder.plan}
                automatic={usingRecommendation}
                failed={riftOrder.failed}
                suggest={() => {
                  setUsingRecommendation(true);
                  riftOrder.recalculate();
                }}
              />
            )}
            {survey && !needsSurvey && slots.blocked && (
              <p className="text-sm text-cyan-200">{slots.label}</p>
            )}
            {needsSurvey && (
              <Link to="/techtree" state={{ reviewNodeId: "PROSPECTING" }}>
                Research Prospecting first →
              </Link>
            )}

            {next && arrivalSite && (
              <p className="text-amber-300 text-sm">
                At arrival · {arrivalSite.name} · {arrivalSite.fighters} Fighters ·{" "}
                {arrivalSite.sentinels} Sentinels
                {!!arrivalSite.bulwarks && ` · ${arrivalSite.bulwarks} Bulwarks`}
              </p>
            )}
            {suggested && arrivalSite && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <button
                  type="button"
                  className="rounded border border-primary/60 px-3 py-2 text-primary disabled:opacity-60"
                  onClick={() => {
                    setUsingRecommendation(true);
                    setSelectedShips({ FIGHTER: recommendedFighters });
                  }}
                  disabled={!recommendedFighters || fighterSeconds >= left}
                >
                  {suggested > readyFighters
                    ? `Use ${readyFighters} available · ${suggested} for full loot`
                    : `Use ${suggested} Fighters for full loot`}
                </button>
                <span>{arrivalSite.fluxChance}% chance of 1 Flux</span>
              </div>
            )}
            {pirate && arrivalSite && (
              <PirateForecast
                site={arrivalSite}
                selected={Object.fromEntries(dispatchShips)}
                config={availableShips}
                flight={etaSeconds}
              />
            )}
            {validMission && missionType === "CONQUER" && user?.licenses && (
              <License compact capacity={user.licenses} />
            )}
            {planning && targetInfo && validMission && missionType && (
              <SiegePlanner
                key={targetInfo.id + missionType}
                target={targetInfo.id}
                mapOrder={!!order}
                mission={missionType}
                config={availableShips}
                available={counts(choices)}
                selected={Object.fromEntries(dispatchShips)}
                choose={setSelectedShips}
                flight={etaSeconds}
                distance={Math.hypot(targetInfo.x - selectedPlanet.x, targetInfo.y - selectedPlanet.y)}
                active={active}
                neutral={neutral}
                own={!!own}
                expedition={
                  missionType !== "CONQUER" && hasPlanning(user) && (user?.planets.length ?? 0) > 1
                    ? (draft) => (
                        <Planner
                          mapOrder={!!order}
                          target={targetInfo}
                          label={String(validMission[1])}
                          mission={missionType}
                          config={availableShips}
                          draft={draft}
                          onSent={() => {
                            setSelectedShips({});
                            if (order) order.onSent();
                            else void fetchShips();
                          }}
                        />
                      )
                    : undefined
                }
              />
            )}
            {choices.length === 0 ? (
              <div className="bg-panel border border-border p-4 text-subtle text-sm font-bold tracking-normal text-center">
                {operation || planning
                  ? "No eligible ships here. Build warships at the shipyard."
                  : "No ships stationed here"}
              </div>
            ) : (
              <div className="fleet-options grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,190px),1fr))]">
                {choices.map((ship) => {
                  const cfg = availableShips[ship.type];
                  if (!cfg) return null;
                  const limit = survey
                    ? 1
                    : missionType === "CONQUER" && ship.type === "COLONY_SHIP"
                      ? 1
                      : ship.count;
                  const q = picked[ship.type] || 0;
                  return (
                    <div
                      key={ship.type}
                      data-picked={q > 0}
                      className="bg-panel border border-border p-2 flex flex-col"
                    >
                      <div className="flex gap-2 mb-2 items-center">
                        <ModelImage
                          src={shipArt(ship.type)}
                          alt={cfg.name}
                          className="w-14 h-14 object-cover border border-border shrink-0"
                        />
                        <div className="flex flex-col overflow-hidden">
                          <span className="text-[13px] font-bold text-foreground truncate">
                            {cfg.name}
                          </span>
                          <span className="text-[13px] text-primary tracking-normal truncate">
                            {ship.count} available{operation && " · " + cfg.offense + " str."}
                            {missionType === "ATTACK" &&
                              cfg.offense > 0 &&
                              " · " + cfg.capacity + " cargo"}
                            {planning &&
                              missionType !== "ATTACK" &&
                              cfg.offense > 0 &&
                              " · " + cfg.cost.population + " strength"}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-1 mt-auto">
                        <input
                          type="number"
                          placeholder="0"
                          min="0"
                          max={limit}
                          value={q || ""}
                          onChange={(e) =>
                            handleShipQuantity(ship.type, String(Math.min(limit, +e.target.value)))
                          }
                          aria-label={cfg.name + " quantity"}
                          disabled={!validMission || isDispatching}
                          className="w-full min-w-0 bg-card border border-border text-center text-sm text-foreground px-1 py-2 focus:outline-none focus:border-primary"
                        />
                        <button
                          disabled={!validMission || isDispatching}
                          onClick={() => handleShipQuantity(ship.type, String(limit))}
                          className="px-2 bg-card text-muted-foreground border border-border hover:text-primary hover:border-primary text-[13px] font-bold tracking-normal transition-colors"
                        >
                          Max
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className={order ? "mission-confirm" : "mission-confirm well"}>
            {!order && dispatchSuccess && <p role="status">Fleet dispatched</p>}
            {dispatchError && <p role="alert">{dispatchError}</p>}
            {operation && <p>{strength.toLocaleString()} sealing strength</p>}
            {targetInfo && dispatchReason && (
              <p className="launch-block" role="status">
                {dispatchReason}
              </p>
            )}
            <div>
              <span>
                {!order && (
                  <strong>
                    {validMission
                      ? validMission[1] + " · " + targetInfo?.name
                      : targetInfo
                        ? "Choose mission"
                        : "Awaiting target"}{" "}
                    ·{" "}
                  </strong>
                )}
                {formatNumber(totalShipsSelected)} ships
                {reinforcing && " · " + population + " strength"}
                {targetInfo && anyShipsSelected && <Arrival seconds={etaSeconds} />}
              </span>
              <button disabled={!canSend || isDispatching} onClick={handleDispatch}>
                <Send size={16} />{" "}
                {isDispatching
                  ? "Sending…"
                  : tooLate
                    ? "Too late"
                    : operation
                      ? "Send warships"
                      : "Dispatch"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Arrival({ seconds }: { seconds: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <small>
      {duration(seconds)} · Arrive about {new Date(now + seconds * 1000).toLocaleTimeString()}
    </small>
  );
}
