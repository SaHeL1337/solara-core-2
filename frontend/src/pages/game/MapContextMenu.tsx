import { roster } from "./RiftPlan";
import { PlanetNightDefense, useUniverseTime } from "@/components/game/NightDefense";
import { ScanRaid } from "./ScanRaid";
import { Expedition } from "./Expeditions";
import { FrontierPanel, type FrontierSite } from "./Frontier";
import { Commander } from "./Commander";
import { MiningPanel, type Field } from "./Mining";
import { sendScan, scanPlan, Intelligence, ScanDialog, ScanCountdown, type Intel } from "./Scanning";
import WikiLink from "@/wiki/WikiLink";
import { ownership, ownershipLabels, type PlanetType } from "@/lib/planets";
import "./conquest.css";
import type { StarInfo, SystemInfo } from "./SolarSystem";
import { MissionDialog } from "./MissionDialog";
import type { Mission } from "./Fleet";
import type { Movement } from "./FlightPaths";
import { markerArt } from "./MapMarker";
import {
  Truck,
  Crosshair,
  Clock3,
  X,
  Orbit,
  Timer,
  Crown,
  Shield,
  Tag as TagIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { formatNumber } from "@/lib/utils";
import { hasPlanning, useGame } from "@/context/GameContext";
import { toast } from "sonner";

export type SpaceObject = {
  id: string;
  type: "planet" | "asteroid" | "anomaly" | "wormhole" | "star" | "site";
  site?: FrontierSite;
  field?: Field;
  star?: StarInfo;
  system?: SystemInfo;
  name: string;
  x: number;
  y: number;
  size: number;
  owner?: string;
  protected?: boolean;
  housing?: { free: number; capacity: number };
  commander?: {
    key: string;
    npc: boolean;
    name: string;
    planets: number;
    overall?: { rank: number | null; score: number };
  };
  planetType?: PlanetType;
  titanium?: number;
  silicate?: number;
  isotope?: number;
  scanStatus?: "stale" | "success" | "failed" | "unscanned";
  wormhole?: {
    threatLevel: number;
    isClosed: boolean;
  };
  conquest?: {
    id?: string;
    isActive: boolean;
    progress: number;
    conquestPoints?: number;
    conquestPointsRequired?: number;
    initiatorId?: string;
  };
};

export type MapHangar = {
  planetId: string;
  counts: Record<string, number>;
  available: Record<string, { distancePerSecond: number; offense: number }>;
  mining: Record<string, import("@/lib/miningForecast").Model>;
};
export interface MapDetailPanelProps {
  inventory?: MapHangar;
  shipError: boolean;
  operation?: import("./RiftStatus").Rift;
  object: SpaceObject;
  movements: Movement[];
  refreshTrigger: number;
  miningBusy: boolean;
  setMiningBusy: (busy: boolean) => void;
  onDispatched: () => void;
  onClose: () => void;
}

export function MapDetailPanel(props: MapDetailPanelProps) {
  const { selectedPlanet } = useGame();
  if (props.object.type === "site" && props.object.site)
    return (
      <FrontierPanel
        key={props.object.id + selectedPlanet?.id + props.object.site.kind}
        {...props}
      />
    );
  return props.object.type === "asteroid" ? (
    <MiningPanel key={props.object.id + selectedPlanet?.id} {...props} />
  ) : (
    <ObjectPanel key={props.object.id + selectedPlanet?.id} {...props} />
  );
}
function ObjectPanel({
  operation,
  inventory,
  shipError,
  object,
  movements,
  refreshTrigger,
  onDispatched,
  onClose,
}: MapDetailPanelProps) {
  const navigate = useNavigate();
  const [mission, setMission] = useState<Mission | null>(null);
  const [revision, setRevision] = useState(0);
  const { selectedPlanet, user, refreshUser, selectPlanet } = useGame();
  const [showMapTagsDropdown, setShowMapTagsDropdown] = useState(false);

  const isPlanet = object.type === "planet";

  const scannersAvailable = inventory ? (inventory.counts.SCANNER ?? 0) : null;
  const [intelStatus, setIntelStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [readingScan, setReadingScan] = useState(false);
  const [raidSeconds, setRaidSeconds] = useState<number>();
  const [report, setReport] = useState<{
    target: string;
    owner?: string;
    intel: Intel;
    estimate?: Record<string, number>;
  }>();
  const scanReport = report?.target === object.id && report.owner === object.owner
    ? report.intel
    : undefined;

  const distance = selectedPlanet
    ? Math.sqrt(Math.pow(object.x - selectedPlanet.x, 2) + Math.pow(object.y - selectedPlanet.y, 2))
    : 0;

  useEffect(() => {
    if (!isPlanet || !selectedPlanet) return;
    const controller = new AbortController();
    setIntelStatus("loading");
    api
      .get("/map/objects/" + object.id + "/report", { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setIntelStatus("ready");
        const r = data.data;
        setReport(r?.data ? {
          target: object.id,
          owner: object.owner,
          intel: { ...r.data, createdAt: r.createdAt },
          estimate: r.estimate,
        } : undefined);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setReport(undefined);
        setIntelStatus("failed");
      });
    return () => controller.abort();
  }, [
    isPlanet,
    object.id,
    object.owner,
    object.scanStatus,
    selectedPlanet?.id,
    revision,
    refreshTrigger,
  ]);

  const control = ownership(object.owner, user?.id);
  const isSelf = isPlanet && control === "own";
  const rival = isPlanet && control === "other" ? object.commander : undefined;
  const userPlanet = isSelf ? user?.planets?.find((p) => p.id === object.id) : undefined;
  const userTags = user?.tags || [];

  const toggleTagOnPlanet = async (planetId: string, tag: any, isAttached: boolean) => {
    try {
      if (isAttached) {
        await api.delete(`/tags/planets/${planetId}/tags/${tag.id}`);
      } else {
        await api.post(`/tags/planets/${planetId}/tags/${tag.id}`);
      }
      await refreshUser();
    } catch (err: any) {
      console.error(err);
    }
  };

  const [scanning, configure] = useState(false);
  // Cover the gap between a successful dispatch and the next movement poll.
  const [launched, setLaunched] = useState<Movement>();
  useEffect(() => {
    if (!launched) return;
    if (movements.some(m => m.id === launched.id)) {
      setLaunched(undefined);
      return;
    }
    const timer = window.setTimeout(() => {
      setLaunched(undefined);
      setRevision(r => r + 1);
    }, Math.max(0, Date.parse(launched.arrivalTime) - Date.now()) + 2000);
    return () => clearTimeout(timer);
  }, [launched, movements]);
  const pending = launched ?? movements.find(
    (m) =>
      m.missionType === "SCAN" &&
      ["EN_ROUTE", "OPERATING"].includes(m.status) &&
      m.targetId === object.id,
  );
  const [sending, setSending] = useState(false);
  function scanSent(movement: Movement) {
    setLaunched(movement);
    configure(false);
    setRevision((r) => r + 1);
    onDispatched();
  }
  async function sendBasic() {
    if (!selectedPlanet || !suggested || pending || sending || intelStatus !== "ready") return;
    setSending(true);
    try {
      scanSent(await sendScan(selectedPlanet, object, suggested));
    } catch (e: any) {
      toast.error(e.response?.data?.error ?? "Dispatch failed");
    } finally {
      setSending(false);
    }
  }
  const suggested = scannersAvailable ? scanPlan(scannersAvailable, scanReport) : undefined;
  const scanDisabled = !suggested || sending || intelStatus !== "ready";
  const military = scanReport?.shipsOnPlanet;
  const outdated =
    object.scanStatus === "stale" ||
    !!scanReport?.failed ||
    (scanReport?.times?.shipsOnPlanet &&
      Date.now() - Date.parse(scanReport.times.shipsOnPlanet) > 3600000);
  const scanFirst = !military || outdated;
  const estimate = scanReport && report?.estimate;
  const stock = estimate ?? scanReport?.resources;
  const garrisonAt = military && (scanReport?.times?.shipsOnPlanet ?? scanReport?.createdAt);
  const resourcesAt = stock && (scanReport?.times?.resources ?? scanReport?.createdAt);
  const sharedAt = garrisonAt && garrisonAt === resourcesAt ? garrisonAt : undefined;
  const warships = Object.entries(inventory?.counts ?? {}).reduce(
    (sum, [type, n]) => sum + ((inventory?.available[type]?.offense ?? 0) > 0 ? n : 0),
    0,
  );
  const upcoming = operation?.next ?? operation?.waves?.find(wave => wave.mark > operation.progress);
  const closed = object.wormhole?.isClosed;
  const intel = isPlanet
    ? isSelf
      ? "Your colony"
      : scanReport
        ? scanReport.probeAt !== undefined
          ? "Battle intel"
          : scanReport.failed ? "Scan intercepted" : ""
        : "No scan report"
    : object.wormhole
      ? closed
        ? "Closed"
        : "Threat level " + object.wormhole.threatLevel + " / 5"
      : "";

  return (
    <>
      <header className="selection-header">
        <img
          className={closed ? "inactive-wormhole" : ""}
          alt=""
          src={`/assets/map/${markerArt(object)}.svg`}
        />
        <div>
          <h2>{object.name}</h2>
          <span>
            {object.system && object.system.name + " · "}[{object.x}, {object.y}]{" "}
            {selectedPlanet && <> · {distance.toFixed(1)} ly</>}
          </span>
        </div>
        <WikiLink
          section={object.type === "anomaly" ? "black-hole-expeditions" : undefined}
          topic={
            object.wormhole
              ? "wormholes"
              : object.conquest?.isActive
                ? "conquest"
                : isPlanet && !isSelf
                  ? "scanning"
                  : "map"
          }
        />
        <button aria-label="Close map details" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="selection-body space-y-3">
        {object.conquest?.isActive && (
          <button className="siege-link" onClick={() => navigate("/conquest/" + object.id)}>
            <Crown size={18} />
            <div>
              <strong>
                {isSelf
                  ? "Under siege"
                  : object.conquest.initiatorId === user?.id
                    ? "Your conquest"
                    : "Conquest in progress"}{" "}
                · {object.conquest.progress}%
              </strong>
              <small>{isSelf ? "View defenses" : "View conquest"} →</small>
            </div>
          </button>
        )}
        {userPlanet && object.housing && (
          <div className="intel-row">
            <span>Population available</span>
            <strong>
              {formatNumber(object.housing.free)} / {formatNumber(object.housing.capacity)}
            </strong>
          </div>
        )}
        {isPlanet && (
          <div>
            <div className="intel-row">
              <span className={rival ? "truncate" : undefined}>
                {rival ? <Commander profile={rival} /> : ownershipLabels[control]}
              </span>
              {!isSelf && (
                <span className="intel-status">
                  {pending ? <ScanCountdown fleet={pending} /> : intel}
                  {sharedAt && !object.protected && (
                    <IntelAge section="Garrison and resources" at={sharedAt} />
                  )}
                </span>
              )}
            </div>
            {rival && (
              <div className="commander-standing">
                <span>
                  {formatNumber(rival.planets)} {rival.planets === 1 ? "planet" : "planets"} ·{" "}
                  {rival.overall?.rank ? "Rank #" + formatNumber(rival.overall.rank) : "Unranked"}
                </span>
                {rival.overall && <span> · {formatNumber(rival.overall.score)} points</span>}
              </div>
            )}
          </div>
        )}
        {isPlanet && object.owner && object.owner !== "SYSTEM" && !mission && (
          <PlanetNightDefense
            scheduled={movements
              .filter(m => m.targetId === object.id && m.status === "EN_ROUTE" &&
                (m.missionType === "ATTACK" || m.missionType === "CONQUER"))
              .map(m => Date.parse(m.arrivalTime))}
            seconds={raidSeconds == null ? [] : [raidSeconds]}
          />
        )}
        {userPlanet && hasPlanning(user) && (
          <div className="colony-tags">
            {userPlanet.tags?.map((tag) => (
              <span style={{ color: tag.color }} key={tag.id}>
                {tag.name}
              </span>
            ))}
            <button
              aria-expanded={showMapTagsDropdown}
              onClick={() => setShowMapTagsDropdown(!showMapTagsDropdown)}
            >
              <TagIcon size={14} /> Edit tags
            </button>
            {showMapTagsDropdown && (
              <div>
                {!userTags.length && (
                  <button onClick={() => navigate("/tags")}>Create a tag</button>
                )}
                {userTags.map((tag) => {
                  const attached = userPlanet.tags?.some((t) => t.id === tag.id) ?? false;
                  return (
                    <label key={tag.id}>
                      <input
                        type="checkbox"
                        checked={attached}
                        onChange={() => toggleTagOnPlanet(userPlanet.id, tag, attached)}
                      />{" "}
                      {tag.name}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {isPlanet && !isSelf && (
          <>
            {object.protected ? (
              <p className="decision-note">Protected from scans, attacks and conquest.</p>
            ) : (
              <>
                {scanReport && (
                  <div className="target-summary">
                    <div>
                      <small>
                        Garrison
                        {!sharedAt && garrisonAt && (
                          <IntelAge section="Garrison" at={garrisonAt} />
                        )}
                      </small>
                      <strong>
                        {military
                          ? formatNumber(military.reduce((n, s) => n + s.count, 0)) + " ships"
                          : "Unknown"}
                      </strong>
                    </div>
                    <div>
                      <small>
                        Resources
                        {!sharedAt && resourcesAt && (
                          <IntelAge section="Resources" at={resourcesAt} />
                        )}
                      </small>
                      <strong>
                        {estimate && <><span aria-hidden>≈ </span><span className="sr-only">Estimated total </span></>}
                        {stock
                          ? formatNumber(Object.values(stock).reduce((a, b) => a + Math.floor(b), 0))
                          : "Unknown"}
                      </strong>
                    </div>
                    {estimate && (
                      <div className="estimated-stock" role="group" aria-label="Estimated resources">
                        {Object.entries(estimate).map(([name, amount]) => (
                          <span key={name}>
                            <small>{name}</small> {formatNumber(Math.floor(amount))}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {!pending && shipError && (
                  <p className="decision-note">Ship counts unavailable. Retrying…</p>
                )}
                {!pending && intelStatus === "failed" && (
                  <button className="decision-note" onClick={() => setRevision(r => r + 1)}>
                    Intel unavailable · Retry
                  </button>
                )}
              </>
            )}
            {scanReport && (
              <details
                className="map-options"
                onToggle={(e) => setReadingScan(e.currentTarget.open)}
              >
                <summary>Report</summary>
                {readingScan && !object.protected && !object.conquest?.isActive && (
                  <ScanRaid
                    target={object}
                    observed={scanReport.createdAt}
                    onPlan={setRaidSeconds}
                    onSent={onDispatched}
                  />
                )}
                <Intelligence report={scanReport} />
              </details>
            )}
          </>
        )}
        {selectedPlanet && !isPlanet && object.type !== "anomaly" && !isSelf && !object.protected && !closed && (
          <div className="trip-line">
            <span>
              From {selectedPlanet.name} [{selectedPlanet.x}, {selectedPlanet.y}]
            </span>
            {inventory && (
              <span>
                {formatNumber(warships)} warships
              </span>
            )}
          </div>
        )}
        {object.wormhole && (
          <div className="intel-row">
            <span>{closed ? "Closed" : (operation?.phase ?? "Active")}</span>
            {!closed && (
              <span className="threat-level">
                Threat {object.wormhole.threatLevel} / 5{" "}
                {Array.from({ length: 5 }, (_, i) => (
                  <i key={i} data-lit={i < object.wormhole!.threatLevel} />
                ))}
              </span>
            )}
          </div>
        )}
        {operation && (
          <>
            <div className="target-summary">
              <div>
                <small>Closure progress</small>
                <strong>{Math.floor(operation.progress * 100)}% sealed</strong>
              </div>
              <div>
                <small>Shared reward</small>
                <strong>{operation.pool} Flux</strong>
              </div>
            </div>
            <div className="intel-row">
              <span>{formatNumber(operation.power)} strength</span>
              <span>{operation.radius ? operation.radius + " ly radius" : "No raids"}</span>
            </div>
            <p className="trip-line">
              {Object.keys(operation.garrison ?? {}).length
                ? "Blocked · Clear " + roster(operation.garrison)
                : upcoming
                  ? "Counterattack at " +
                    Math.round(upcoming.mark * 100) +
                    "% · " +
                    roster(upcoming.enemy)
                  : "No more counterattacks at this level."}
            </p>
            {operation.raids.map((r) => (
              <div key={r.id} className="intel-row">
                Raid targeting {r.target.name} · {formatNumber(r.strength)} strength
              </div>
            ))}
          </>
        )}
        {object.type === "anomaly" && selectedPlanet && (
          <Expedition
            key={object.id + selectedPlanet.id}
            target={object.id}
            onSent={() => {
              toast.success("Expedition launched");
              onDispatched();
            }}
          />
        )}
        {/* Active Fleet Activities */}
        {movements.length > 0 && (
          <details className="map-options">
            <summary>Active fleets · {movements.length}</summary>
            <div className="space-y-2">
              {movements.map((m) => (
                <FleetActivityItem key={m.id} fleet={m} />
              ))}
            </div>
          </details>
        )}
      </div>

      {!closed && object.type !== "anomaly" && (
        <footer className="selection-actions">
          {object.wormhole ? (
            <>
              <button className="main-action" disabled={closed} onClick={() => setMission("HOLD")}>
                {Object.keys(operation?.garrison ?? {}).length
                  ? "Clear garrison"
                  : "Join operation"}
              </button>
              <button onClick={() => navigate("/wormholes?event=" + object.id)}>Details</button>
            </>
          ) : isSelf ? (
            <>
              <button
                className="main-action"
                onClick={() => {
                  selectPlanet(object.id);
                  navigate("/dashboard");
                }}
              >
                <Orbit size={16} /> Manage colony
              </button>
              {user && user.planets.length > 1 && (
                <button
                  onClick={() =>
                    navigate("/trading?tab=transport&to=" + encodeURIComponent(object.id))
                  }
                >
                  <Truck size={16} /> Send resources
                </button>
              )}
              {selectedPlanet?.id !== object.id && (
                <button onClick={() => setMission("SUPPORT")}>
                  <Shield size={16} />{" "}
                  {object.conquest?.isActive ? "Break siege" : "Guard · 30 min"}
                </button>
              )}
            </>
          ) : object.protected ? (
            <>
              <button onClick={() => navigate("/wiki/map#attack-protection")}>
                <Shield size={16} /> Attack protection active
              </button>
              {object.conquest?.isActive && object.conquest.initiatorId !== user?.id && (
                <button onClick={() => setMission("SUPPORT")}>Support defender</button>
              )}
            </>
          ) : (
            <>
              {isPlanet && !pending && suggested?.warning && intelStatus === "ready" && (
                <p id="probe-risk">{suggested.warning}</p>
              )}
              {isPlanet && (pending ? (
                <button disabled>Scanning…</button>
              ) : scannersAvailable === 0 ? (
                <button onClick={() => navigate("/shipyard")}>Build probes</button>
              ) : (
                <>
                  <button
                    className={scanFirst ? "main-action" : ""}
                    disabled={scanDisabled}
                    aria-describedby={suggested?.warning ? "probe-risk" : undefined}
                    onClick={sendBasic}
                  >
                    Scan (basic)
                  </button>
                  <button disabled={scanDisabled} onClick={() => configure(true)}>
                    Scan (advanced)
                  </button>
                </>
              ))}
              {object.conquest?.isActive ? (
                <>
                  <button onClick={() => setMission("HOLD")}>
                    <Crown size={16} /> Reinforce attacker
                  </button>
                  {object.conquest.initiatorId !== user?.id && (
                    <button onClick={() => setMission("SUPPORT")}>
                      <Shield size={16} /> Support defender
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    className={!scanFirst || !scannersAvailable || !!pending ? "main-action" : ""}
                    onClick={() => setMission("ATTACK")}
                  >
                    <Crosshair size={16} /> Attack
                  </button>
                  <button
                    disabled={object.conquest?.isActive}
                    onClick={() => setMission("CONQUER")}
                  >
                    <Crown size={16} /> {object.owner === "SYSTEM" ? "Colonize" : "Conquer"}
                  </button>
                </>
              )}
            </>
          )}
        </footer>
      )}
      {scanning &&
        !object.protected &&
        selectedPlanet &&
        !isSelf &&
        !!scannersAvailable &&
        intelStatus !== "failed" &&
        !pending && (
          <ScanDialog
            key={[object.owner, scannersAvailable, scanReport?.createdAt].join(":")}
            origin={selectedPlanet}
            target={object}
            available={scannersAvailable}
            ready={intelStatus === "ready"}
            report={scanReport}
            onClose={() => configure(false)}
            onSent={scanSent}
          />
        )}
      {mission && !closed && (
        <MissionDialog
          mission={mission}
          object={object}
          distance={distance}
          intel={intel}
          onClose={() => setMission(null)}
          onSent={() => {
            toast.success("Fleet dispatched to " + object.name);
            setMission(null);
            setRevision((v) => v + 1);
            onDispatched();
          }}
        />
      )}
    </>
  );
}

/* ── Helpers ─────────────────────────────────────────── */

function FleetActivityItem({ fleet }: { fleet: any }) {
  const [timeLeft, setTimeLeft] = useState<number>(0);

  useEffect(() => {
    const updateTime = () => {
      let targetTime = 0;
      if (["EN_ROUTE", "OPERATING"].includes(fleet.status)) {
        targetTime = new Date(
          fleet.expeditionSeconds && Date.now() < Date.parse(fleet.operateAt)
            ? fleet.operateAt
            : fleet.arrivalTime,
        ).getTime();
      } else if (fleet.returnArrivalTime) {
        targetTime = new Date(fleet.returnArrivalTime).getTime();
      }

      if (targetTime === 0) {
        setTimeLeft(0);
        return;
      }

      const diff = Math.max(0, Math.floor((targetTime - Date.now()) / 1000));
      setTimeLeft(diff);
    };

    updateTime();
    const id = setInterval(updateTime, 1000);
    return () => clearInterval(id);
  }, [fleet]);

  const totalShips = Array.isArray(fleet.ships)
    ? fleet.ships.reduce((a: number, b: any) => a + b.count, 0)
    : Object.entries(fleet.ships || {}).reduce((a: number, [_, count]: any) => a + count, 0);

  const missionColor =
    {
      ATTACK: "text-red-400 border-red-500/20 bg-red-500/5",
      MINE: "text-primary border-primary/20 bg-primary/5",
      SCAN: "text-emerald-400 border-emerald-500/20 bg-emerald-500/5",
      EXPLORE: "text-indigo-400 border-indigo-500/20 bg-indigo-500/5",
      SUPPORT: "text-amber-400 border-amber-500/20 bg-amber-500/5",
      CONQUER: "text-amber-300 border-amber-400/20 bg-amber-400/5",
    }[fleet.missionType as string] || "text-muted-foreground border-input/20 bg-subtle/5";

  return (
    <div className={`p-3 border rounded ${missionColor} flex flex-col gap-1.5`}>
      <div className="flex justify-between items-center">
        <span className="text-[13px] font-bold tracking-normal">
          {fleet.scanMode ?? fleet.missionType} {fleet.scanMode ? "scan" : "mission"}
          {fleet.waveNumber && " · Wave " + fleet.waveNumber + "/" + fleet.waveCount}
        </span>
        <span className="text-[13px] font-mono font-semibold uppercase tracking-wide opacity-80">
          {["EN_ROUTE", "OPERATING"].includes(fleet.status)
            ? fleet.expeditionSeconds && Date.now() >= Date.parse(fleet.operateAt)
              ? "Exploring"
              : fleet.scanMode && timeLeft <= fleet.scanSeconds
                ? "Scanning"
                : "En Route"
            : fleet.status === "HOLDING"
              ? "Holding"
              : fleet.expeditionSeconds && Date.now() < Date.parse(fleet.departedAt)
                ? "Delayed"
                : "Returning"}
        </span>
      </div>
      <div className="flex justify-between items-center text-sm">
        <span className="text-foreground font-medium">{totalShips} Ships</span>
        <span className="font-mono text-foreground flex items-center gap-1">
          <Timer className="size-3" />
          {timeLeft > 0 ? `${Math.floor(timeLeft / 60)}m ${timeLeft % 60}s` : "Arrived"}
        </span>
      </div>
    </div>
  );
}

function IntelAge({ section, at }: { section: string; at: string }) {
  const age = formatScanAge(useUniverseTime() - Date.parse(at));
  return (
    <time className="intel-age" dateTime={at} aria-label={section + " observed " + age + " ago"}>
      <Clock3 size={14} aria-hidden /> {age} ago
    </time>
  );
}

function formatScanAge(diffMs: number): string {
  const diffMins = Math.max(0, Math.floor(diffMs / 60000));

  if (diffMins < 1) return "<1m";
  if (diffMins < 60) return `${diffMins}m`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d`;
}
