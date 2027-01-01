import { StorageWarning, type Overflow } from "@/components/game/StorageWarning";
import { Discoveries } from "./Expeditions";
import { ChronicleBrief } from "./ChronicleBrief";
import { flightLeg } from "@/lib/flightLeg";
import { Rename } from "./Names";
import { Commander } from "./Commander";
import { Place, type Point } from "./messages/Links";
import { TradeActivity } from "./freight/Activity";
import { useQueueFinish } from "./useQueueFinish";
import { DefenseAlerts, useDefense } from "@/components/game/DefenseAlerts";
import { orderProgress } from "@/lib/shipProduction";
import { useProduction } from "./useProduction";
import { type ActiveConquest, conquestRole, outcome, timeLeft } from "./conquest";
import "./conquest.css";
import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { duration, formatNumber, formatTime } from "@/lib/utils";
import {
  ChevronRight,
  ChevronDown,
  Target,
  Pickaxe,
  Map as MapIcon,
  ArrowRight,
  Package,
  Ship,
  Crown,
  Shield,
  Building2,
  BookOpen,
  Rocket,
  ChevronsDown,
  ChevronsUp,
  Crosshair,
} from "lucide-react";
import "./overview.css";
import { DashboardStats } from "./DashboardStats";

import { AttackProtection, RiftAlerts, useRifts } from "./RiftStatus";
// ─── Types ────────────────────────────────────────────────────

type FleetPoint = { id: string; name: string; x: number; y: number };

type FleetMovement = {
  overflow?: Overflow;
  id: string;
  waveNumber?: number;
  waveCount?: number;
  guardUntil?: string;
  siegeId?: string;
  targetOwner?: "SYSTEM";
  targetCommander?: { key: string; name: string };
  encounter?: string | null;
  missionType: "ATTACK" | "MINE" | "EXPLORE" | "CONQUER" | "HOLD" | "SCAN" | "SUPPORT";
  miningRate?: number;
  cargoLimit?: number;
  recovery?: boolean;
  targetX?: number | null;
  targetY?: number | null;
  status: "OPERATING" | "EN_ROUTE" | "RETURNING" | "HOLDING";
  scanMode?: string;
  scanSeconds?: number;
  expeditionSeconds?: number;
  expedition?: { mode: string; condition: string };
  startTime: string;
  arrivalTime: string;
  returnArrivalTime?: string;
  departedAt?: string;
  origin?: FleetPoint | null;
  target?: (FleetPoint & { type?: string; inactive?: boolean }) | null;
  ships: { type: string; count: number }[];
  resources: { type: string; amount: number }[];
};

type MissionFilter =
  "ALL" | "ATTACK" | "MINE" | "EXPLORE" | "CONQUER" | "HOLD" | "SCAN" | "SUPPORT";
type DirectionFilter = "ALL" | "OUTBOUND" | "INBOUND";

const FLEET_COLLAPSED_COUNT = 4;
const Colony = lazy(() => import("./colony/Colony"));
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}
export default function Dashboard() {
  const desktop = useMedia("(min-width: 1001px)");
  const narrow = useMedia("(max-width: 760px)");
  const rifts = useRifts();
  const { hash } = useLocation();
  const { user, selectedPlanet } = useGame();
  const { operations: activeConquests } = useDefense();
  const [movements, setMovements] = useState<FleetMovement[]>([]);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Fleet filter/expand state
  const [missionFilter, setMissionFilter] = useState<MissionFilter>("ALL");
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("ALL");
  const [fleetExpanded, setFleetExpanded] = useState(false);
  const [fleetPage, setFleetPage] = useState(0);
  const movementVersion = useRef("initial");
  const loadingMovements = useRef(false);

  // Activity feed state
  const [buildingQueue, setBuildingQueue] = useState<any[]>([]);
  const [techQueue, setTechQueue] = useState<any[]>([]);
  const { queue: shipQueue, departures } = useProduction(selectedPlanet?.id);
  const [buildingConfigs, setBuildingConfigs] = useState<Record<string, any>>({});
  const [techNodes, setTechNodes] = useState<Record<string, any>>({});
  const [now, setNow] = useState(Date.now());

  const fetchDashboardData = useCallback(async () => {
    if (loadingMovements.current) return;
    loadingMovements.current = true;
    try {
      const { data } = await api.get("/fleet/movements", {
        params: { version: movementVersion.current },
      });
      if (data.data) {
        movementVersion.current = data.version;
        setMovements(data.data);
      }
    } catch (err) {
      console.error("Failed to fetch dashboard data", err);
    } finally {
      loadingMovements.current = false;
      setIsLoading(false);
    }
  }, []);

  const fetchActivityData = useCallback(async () => {
    if (!selectedPlanet?.id) return;
    try {
      const [buildingsRes, techRes] = await Promise.all([
        api.get(`/buildings/buildings?planetId=${selectedPlanet.id}`),
        api.get("/techtree"),
      ]);
      setBuildingQueue(buildingsRes.data.data.queue || []);
      setBuildingConfigs(buildingsRes.data.data.available || {});
      setTechQueue(techRes.data.queue || []);
      setTechNodes(techRes.data.nodes || {});
    } catch (err) {
      console.error("Failed to fetch activity data", err);
    }
  }, [selectedPlanet?.id]);

  useQueueFinish(fetchActivityData, buildingQueue[0]?.finishedAt, techQueue[0]?.finishedAt);

  useEffect(() => {
    fetchDashboardData();
    const interval = setInterval(fetchDashboardData, 5000);
    return () => clearInterval(interval);
  }, [fetchDashboardData]);

  useEffect(() => {
    fetchActivityData();
    const interval = setInterval(() => {
      fetchActivityData();
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchActivityData]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Combined Operations (Movements + Ongoing Conquests)
  const combinedOperations = useMemo(() => {
    const items: Array<
      | { kind: "mining"; data: FleetMovement[] }
      | { kind: "movement"; data: FleetMovement }
      | { kind: "conquest"; data: ActiveConquest }
    > = [];

    // Add active conquests under CONQUER or ALL
    if (directionFilter === "ALL" && (missionFilter === "ALL" || missionFilter === "CONQUER")) {
      activeConquests.forEach((c) => {
        items.push({ kind: "conquest", data: c });
      });
    }

    // The conquest links to the full fleet breakdown. Keep individual holds in mission filters.
    const targets = new Set(activeConquests.map((c) => c.spaceObjectId));
    const fields = new Map<string, FleetMovement[]>();
    movements.forEach((m) => {
      if (
        (missionFilter === "ALL" || missionFilter === "CONQUER") &&
        m.status === "HOLDING" &&
        m.target &&
        targets.has(m.target.id)
      )
        return;
      if (missionFilter !== "ALL" && m.missionType !== missionFilter) return;
      if (directionFilter === "OUTBOUND" && m.status !== "EN_ROUTE") return;
      if (directionFilter === "INBOUND" && m.status !== "RETURNING") return;
      if (m.missionType === "MINE") {
        const key = m.target?.id ?? m.id;
        let group = fields.get(key);
        if (!group) {
          group = [];
          fields.set(key, group);
          items.push({ kind: "mining", data: group });
        }
        group.push(m);
        return;
      }
      items.push({ kind: "movement", data: m });
    });

    return items;
  }, [movements, activeConquests, missionFilter, directionFilter]);

  useEffect(() => setFleetPage(0), [missionFilter, directionFilter, fleetExpanded]);
  // Explicit navigation moves keyboard focus to the new rows. Fleet polling never does.
  const nextRow = useRef<number | null>(null);
  useEffect(() => {
    const index = nextRow.current;
    nextRow.current = null;
    if (index === null) return;
    const rows = document.getElementById("fleet-operations")?.children;
    const row = rows?.item(index);
    const control = row instanceof HTMLAnchorElement ? row : row?.querySelector<HTMLElement>(".fleet-operation");
    control?.focus();
  }, [fleetExpanded, fleetPage]);
  const pageSize = 25;
  const pages = Math.ceil(combinedOperations.length / pageSize);
  const page = Math.max(0, Math.min(fleetPage, pages - 1));
  const visibleOperations = fleetExpanded
    ? combinedOperations.slice(page * pageSize, (page + 1) * pageSize)
    : combinedOperations.slice(0, FLEET_COLLAPSED_COUNT);
  const hiddenCount = combinedOperations.length - visibleOperations.length;

  useEffect(() => {
    if (!isLoading && hash === "#fleet-activity") {
      document.getElementById("fleet-activity")?.focus();
    }
  }, [hash, isLoading]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-12">
        <div className="text-primary animate-pulse font-bold tracking-widest uppercase text-sm">
          Initializing Dashboard...
        </div>
      </div>
    );
  }

  const planet = selectedPlanet;
  const operationCount = movements.length + activeConquests.length;
  const coords = planet ? `?x=${planet.x}&y=${planet.y}` : "";

  const protection = <AttackProtection shield={rifts.shield} now={rifts.now} />;
  const banner = (
    <section className="vista">
      <div className="vista-summary">
        <span>
          {user?.displayName || user?.username} · {user?.planets.length}{" "}
          {user?.planets.length === 1 ? "planet" : "planets"}
        </span>
        {narrow && (
          <a href="#planet-activity">
            Planet activity <ChevronDown size={16} aria-hidden />
          </a>
        )}
      </div>
      <div className="planet-heading">
        <h1>{planet?.name || "Overview"}</h1>
        {planet && <Rename label name={planet.name} planetId={planet.id} />}
      </div>
      <div className="vista-actions">
        <Link to={"/map" + coords}>
          <Crosshair size={16} /> {planet && `[${planet.x}, ${planet.y}]`} View map{" "}
          <ArrowRight size={16} />
        </Link>
        {protection}
      </div>
    </section>
  );
  const scene =
    desktop && planet && Object.keys(buildingConfigs).length ? (
      <Suspense fallback={banner}>
        <Colony
          planet={planet}
          protection={protection}
          buildings={buildingConfigs}
          queue={buildingQueue}
          departures={departures}
        />
      </Suspense>
    ) : (
      banner
    );
  const planetActivity = (
    <section
      className="module planet-activity"
      id="planet-activity"
      tabIndex={-1}
      aria-labelledby="planet-title"
    >
      <h2 id="planet-title">Planet activity</h2>
      <ActivityRow
        icon={Building2}
        label="Buildings"
        queue={buildingQueue}
        configs={buildingConfigs}
        now={now}
        linkTo="/buildings"
        type="building"
      />
      <ActivityRow
        icon={BookOpen}
        label="Research"
        queue={techQueue}
        configs={techNodes}
        now={now}
        linkTo="/techtree"
        type="tech"
      />
      <ActivityRow
        icon={Rocket}
        label="Shipyard"
        queue={shipQueue}
        now={now}
        linkTo="/shipyard"
        type="ship"
      />
    </section>
  );
  return (
    <div className="overview">
      <DefenseAlerts now={now} />
      <nav className="overview-shortcuts" aria-label="Skip to activity">
        <a href="#fleet-activity">Skip to fleet activity</a>
        <a href="#planet-activity">Skip to planet activity</a>
      </nav>
      <RiftAlerts {...rifts} />
      {scene}
      <div className="overview-columns">
        <div className="overview-stack">
          <section
            className="module fleet-panel"
            id="fleet-activity"
            tabIndex={-1}
            aria-labelledby="fleet-title"
          >
            <header className="fleet-heading">
              <h2 id="fleet-title">
                Fleet activity{" "}
                <span>
                  · {combinedOperations.length}
                  <span className="sr-only">
                    {" "}
                    {combinedOperations.length === 1 ? "operation" : "operations"}
                  </span>
                </span>
              </h2>
              <Link to="/fleet">
                Send fleet <ArrowRight size={16} aria-hidden />
              </Link>
              {(operationCount > 1 || missionFilter !== "ALL" || directionFilter !== "ALL") && (
                <div className="fleet-filters" role="group" aria-label="Filter fleet activity">
                  <select
                    aria-label="Mission"
                    value={missionFilter}
                    onChange={(e) => setMissionFilter(e.target.value as MissionFilter)}
                  >
                    <option value="ALL">All missions</option>
                    {["Attack", "Mine", "Explore", "Conquer", "Hold", "Scan", "Support"].map(
                      (name) => (
                        <option value={name.toUpperCase()} key={name}>
                          {name === "Hold"
                            ? "Reinforce / rift"
                            : name === "Support"
                              ? "Guard / relief"
                              : name === "Conquer"
                                ? "Colonize / conquer"
                                : name}
                        </option>
                      ),
                    )}
                  </select>
                  <select
                    aria-label="Direction"
                    value={directionFilter}
                    onChange={(e) => setDirectionFilter(e.target.value as DirectionFilter)}
                  >
                    <option value="ALL">All routes</option>
                    <option value="OUTBOUND">Outbound</option>
                    <option value="INBOUND">Inbound</option>
                  </select>
                </div>
              )}
            </header>
            {combinedOperations.length === 0 ? (
              <p className="flex items-center gap-3 p-5 text-muted-foreground">
                <Ship size={21} />
                {operationCount ? "No matching missions" : "No active missions"}
              </p>
            ) : (
              <>
                <div id="fleet-operations">
                  {visibleOperations.map((op) =>
                    op.kind === "mining" ? (
                      <MiningRow
                        key={op.data[0].target?.id ?? op.data[0].id}
                        fleets={op.data}
                        now={now}
                      />
                    ) : op.kind === "movement" ? (
                      <FleetCard
                        key={`m-${op.data.id}`}
                        fleet={op.data}
                        now={now}
                        isExpanded={expandedId === op.data.id}
                        toggleExpand={() =>
                          setExpandedId(expandedId === op.data.id ? null : op.data.id)
                        }
                      />
                    ) : (
                      <Link
                        className="siege-link"
                        key={`c-${op.data.id}`}
                        to={"/conquest/" + op.data.spaceObjectId}
                      >
                        <div>
                          <strong>
                            {op.data.name} · {op.data.progress}%
                          </strong>
                          <small>
                            {conquestRole(op.data, user?.id)}{op.data.paused && " · Night pause"} · {op.data.totalHoldingPopulation}{" "}
                            strength
                          </small>
                        </div>
                        <div>
                          {outcome(op.data, op.data.type === "wormhole")}
                          <small>Est. {timeLeft(op.data.resolutionAt, now)}</small>
                        </div>
                        <ChevronRight size={17} />
                      </Link>
                    ),
                  )}
                </div>

                {fleetExpanded && pages > 1 && (
                  <div className="flex items-center justify-between p-3">
                    <button
                      className="control"
                      disabled={!page}
                      onClick={() => {
                        nextRow.current = 0;
                        setFleetPage(page - 1);
                      }}
                    >
                      Previous
                    </button>
                    <span>
                      {page + 1} / {pages}
                    </span>
                    <button
                      className="control"
                      disabled={page + 1 >= pages}
                      onClick={() => {
                        nextRow.current = 0;
                        setFleetPage(page + 1);
                      }}
                    >
                      Next
                    </button>
                  </div>
                )}
                {combinedOperations.length > FLEET_COLLAPSED_COUNT && (
                  <button
                    onClick={() => {
                      if (!fleetExpanded) nextRow.current = FLEET_COLLAPSED_COUNT;
                      setFleetExpanded(!fleetExpanded);
                    }}
                    className="more-operations"
                    aria-controls="fleet-operations"
                    aria-expanded={fleetExpanded}
                  >
                    {fleetExpanded ? (
                      <>
                        <ChevronsUp className="w-4 h-4" />
                        Show fewer operations
                      </>
                    ) : (
                      <>
                        <ChevronsDown className="w-4 h-4" />
                        Show {hiddenCount} more operation{hiddenCount !== 1 ? "s" : ""}
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </section>
          {narrow && planetActivity}
          {planet?.trading && planet.trading.total > 0 && (
            <TradeActivity key={planet.id} activity={planet.trading} now={now} />
          )}
          <Discoveries revision={movements} onSent={fetchDashboardData} />
        </div>
        <div className="overview-stack">
          {!narrow && planetActivity}
          <DashboardStats />
          <ChronicleBrief />
        </div>
      </div>
    </div>
  );
}

// ─── Activity Row Component ───────────────────────────────────

function ActivityRow({
  icon: Icon,
  label,
  queue,
  configs = {},
  now,
  linkTo,
  type,
}: {
  icon: any;
  label: string;
  queue: any[];
  configs?: Record<string, any>;
  now: number;
  linkTo: string;
  type: "building" | "tech" | "ship";
}) {
  const activeItem = queue.length > 0 ? queue[0] : null;

  if (!activeItem?.startedAt) {
    return (
      <Link to={linkTo} className="activity">
        <Icon size={20} aria-hidden />
        <strong>{label}</strong>
        <span className="ml-auto text-muted-foreground">Idle</span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    );
  }

  let itemName: string;
  let progress: number;
  let remSec: number;
  if (type === "ship") {
    const batch = orderProgress(activeItem, now);
    progress = batch.percent;
    remSec = batch.secondsLeft;
    itemName = activeItem.name ?? activeItem.shipType;
    if (activeItem.quantity > 1) {
      itemName += ` · ${activeItem.completedCount}/${activeItem.quantity}`;
    }
  } else {
    const key = type === "building" ? activeItem.buildingType : activeItem.nodeId;
    itemName = configs[key]?.name || key;
    if (type === "building" && activeItem.targetLevel)
      itemName += " · Level " + activeItem.targetLevel;
    const elapsed = Math.max(0, Math.floor((now - Date.parse(activeItem.startedAt)) / 1000));
    progress = Math.min(100, (elapsed / Math.max(1, activeItem.durationSec)) * 100);
    remSec = Math.max(0, activeItem.durationSec - elapsed);
  }

  return (
    <Link to={linkTo} className="activity">
      <Icon size={20} aria-hidden />
      <div className="flex-1 min-w-0">
        <strong className="block">{itemName}</strong>
        <div className="text-sm text-muted-foreground">
          {label} {queue.length > 1 && `· +${queue.length - 1} queued`}
        </div>
        <div
          className="h-1 bg-border mt-1"
          role="progressbar"
          aria-label={label + " progress"}
          aria-valuetext={Math.floor(progress) + "% complete"}
          aria-valuenow={Math.floor(progress)}
        >
          <div className="h-full bg-primary" style={{ width: progress + "%" }} />
        </div>
      </div>
      <span className="queue-remaining">
        {!activeItem.pausedAt && remSec > 0 && <span className="sr-only">Time remaining </span>}
        {activeItem.pausedAt
          ? "Paused"
          : type === "ship" && !remSec
            ? "Finishing"
            : formatTime(remSec)}
      </span>
      <ChevronRight size={18} aria-hidden />
    </Link>
  );
}

function FlightProgress({ fleet, now }: { fleet: FleetMovement; now: number }) {
  const leg = flightLeg(fleet, now);
  if (!leg) return null;
  const percent = leg.progress * 100;
  const label = leg.returning ? "Return flight" : "Outbound flight";
  return (
    <span
      className="flight-progress"
      data-return={leg.returning}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.floor(percent)}
      aria-valuetext={Math.floor(percent) + "% of flight complete"}
    >
      <span style={{ width: percent + "%" }} />
    </span>
  );
}

function earliest(fleets: FleetMovement[], field: "arrivalTime" | "returnArrivalTime") {
  return fleets.reduce<FleetMovement | undefined>(
    (next, f) => (!next || Date.parse(f[field]!) < Date.parse(next[field]!) ? f : next),
    undefined,
  );
}

function MiningRow({ fleets, now }: { fleets: FleetMovement[]; now: number }) {
  const first = fleets[0];
  const x = first.targetX ?? first.target?.x,
    y = first.targetY ?? first.target?.y;
  const url = first.target ? "/mining/" + first.target.id : "/map?x=" + x + "&y=" + y;
  const working = fleets.filter((f) => f.status === "OPERATING" && !f.recovery);
  const returning = fleets.filter((f) => f.status === "RETURNING");
  const outbound = fleets.filter((f) => f.status === "EN_ROUTE");
  const recovering = fleets.filter((f) => f.status === "OPERATING" && f.recovery);
  const outboundLeg = earliest(outbound, "arrivalTime");
  const returningLeg = earliest(returning, "returnArrivalTime");
  const cargo = (group: FleetMovement[]) =>
    group.reduce((sum, f) => sum + f.resources.reduce((n, r) => n + r.amount, 0), 0);
  const loaded = cargo(working);
  const capacity = working.reduce((n, f) => n + (f.cargoLimit ?? 0), 0);
  const rate = working.reduce((n, f) => n + (f.miningRate ?? 0), 0);
  const ships = fleets.reduce((n, f) => n + f.ships.reduce((s, t) => s + t.count, 0), 0);
  const nextFull = Math.min(
    ...working
      .filter((f) => f.miningRate)
      .map((f) => Date.parse(f.arrivalTime) + (60000 * (f.cargoLimit ?? 0)) / f.miningRate!),
  );
  const countdown = (end: number) => (end > now ? duration((end - now) / 1000) : "soon");
  return (
    <StorageWarning risk={fleets.flatMap(f => f.overflow ? [f.overflow] : [])}>
    <Link to={url} className="fleet-operation mining-row">
      <div className="operation-body">
        <div className="operation-heading">
          <strong>
            <Pickaxe size={17} aria-hidden />
            Mining
          </strong>
          <span className="operation-route">
            {first.target?.name ?? "Depleted field"} [{x}, {y}]
          </span>
          <span className="operation-ships">
            {formatNumber(ships)} {ships === 1 ? "ship" : "ships"}
          </span>
        </div>
        {capacity > 0 && (
          <>
            <div className="operation-status">
              <span>
                {formatNumber(loaded)} / {formatNumber(capacity)} ore
                <span aria-hidden> · {Math.floor((loaded * 100) / capacity)}%</span>
                {" · +"}
                {formatNumber(rate)}/min
              </span>
              {Number.isFinite(nextFull) && (
                <strong>
                  {working.length > 1 ? "Next hold full" : "Full"}{" "}
                  {nextFull > now ? "in ~" + countdown(nextFull) : "soon"}
                </strong>
              )}
            </div>
            <progress
              className="meter"
              aria-label="Mining holds filled"
              aria-valuetext={Math.floor((loaded * 100) / capacity) + "% full"}
              max={capacity}
              value={loaded}
            />
          </>
        )}
        {outbound.length + recovering.length + returning.length > 0 && (
          <div className="mine-transit">
            {outboundLeg && (
              <div>
                <span>
                  {outbound.length > 1 ? outbound.length + " outbound · next" : "Outbound"}
                </span>
                <span>{countdown(Date.parse(outboundLeg.arrivalTime))}</span>
                <FlightProgress key={outboundLeg.id} fleet={outboundLeg} now={now} />
              </div>
            )}
            {!!recovering.length && (
              <span>
                {recovering.length} recovering debris ·{" "}
                {countdown(Math.min(...recovering.map((f) => Date.parse(f.arrivalTime) + 20000)))}
              </span>
            )}
            {returningLeg && (
              <div>
                <span>{formatNumber(cargo(returning))} ore returning</span>
                <span>
                  {returning.length > 1 ? "Next " : ""}
                  {countdown(Date.parse(returningLeg.returnArrivalTime!))}
                </span>
                <FlightProgress key={returningLeg.id} fleet={returningLeg} now={now} />
              </div>
            )}
          </div>
        )}
      </div>
      <ChevronRight size={17} aria-hidden />
    </Link>
    </StorageWarning>
  );
}

function FleetLocation({ label, point }: { label: string; point?: Point | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {point && Number.isFinite(point.x) && Number.isFinite(point.y) ? (
          <Place point={point} />
        ) : (
          "Location unavailable"
        )}
      </dd>
    </div>
  );
}

function FleetCard({
  fleet,
  now,
  isExpanded,
  toggleExpand,
}: {
  fleet: FleetMovement;
  now: number;
  isExpanded: boolean;
  toggleExpand: () => void;
}) {
  const returning = fleet.status === "RETURNING";
  const leg = flightLeg(fleet, now);
  const scanning =
    fleet.scanMode && !returning && (fleet.status === "OPERATING" || (leg && now >= leg.end));
  const exploring =
    !!fleet.expeditionSeconds &&
    !returning &&
    (fleet.status === "OPERATING" || (!!leg && now >= leg.end));
  const delayed =
    !!fleet.expeditionSeconds && returning && now < Date.parse(fleet.departedAt ?? "");
  const deadline =
    fleet.status === "HOLDING"
      ? fleet.guardUntil
      : returning
        ? fleet.returnArrivalTime
        : fleet.arrivalTime;
  const end =
    scanning || exploring
      ? Date.parse(fleet.arrivalTime)
      : (leg?.end ?? Date.parse(deadline ?? ""));
  const timeLeft = Math.max(0, Math.ceil((end - now) / 1000));
  const origin = fleet.origin?.name || "Unknown";
  const target = fleet.target?.name || (fleet.encounter === "PIRATE" ? "Pirate site" : "Destroyed");
  // Return flights reverse only the summary arrow. A vanished site may have been replaced.
  const { targetX, targetY } = fleet;
  const destination = fleet.target?.inactive
    ? { name: target + " (last known)", x: fleet.target.x, y: fleet.target.y }
    : fleet.target ?? (targetX != null && targetY != null
      ? { name: "Last known position", x: targetX, y: targetY }
      : null);

  const missionIcon = {
    SCAN: <Crosshair size={16} />,
    SUPPORT: <Shield size={16} />,
    ATTACK: <Target className="w-4 h-4 text-red-400" />,
    MINE: <Pickaxe className="w-4 h-4 text-primary" />,
    EXPLORE: <MapIcon className="w-4 h-4 text-indigo-400" />,
    CONQUER: <Crown className="w-4 h-4 text-amber-400" />,
    HOLD: <Shield className="w-4 h-4 text-emerald-400" />,
  }[fleet.missionType];

  const totalShips = fleet.ships.reduce((a, b) => a + b.count, 0);

  const name = fleet.expedition
    ? fleet.expedition.mode === "RECON"
      ? "Recon"
      : fleet.expedition.mode === "DEEP"
        ? "Deep dive"
        : "Expedition"
    : fleet.scanMode
      ? fleet.scanMode.toLowerCase() + " scan"
      : fleet.target?.type === "WORMHOLE"
        ? "Rift operation"
        : fleet.missionType === "SUPPORT"
          ? fleet.siegeId
            ? "Relief"
            : "Guard"
          : fleet.missionType === "HOLD"
            ? "Reinforce"
            : fleet.missionType === "CONQUER" && fleet.targetOwner === "SYSTEM"
              ? "Colonize"
              : fleet.missionType.toLowerCase();
  const status = exploring
    ? "Exploring"
    : delayed
      ? "Delayed"
      : scanning
        ? "Scanning"
        : returning
          ? "Returning"
          : fleet.status === "HOLDING"
            ? "Holding"
            : "Outbound";
  const detailsId = "manifest-" + fleet.id;

  return (
    <div>
      <StorageWarning risk={fleet.overflow && [fleet.overflow]}>
      <button
        type="button"
        className="fleet-operation"
        onClick={toggleExpand}
        aria-expanded={isExpanded}
        aria-controls={isExpanded ? detailsId : undefined}
      >
        <span className="operation-body">
          <span className="operation-heading">
            <strong>
              <span aria-hidden>{missionIcon}</span>
              {name}
            </strong>
            <span className="operation-route">
              <span className="sr-only">From </span>
              {returning ? target : origin}
              <span aria-hidden> → </span>
              <span className="sr-only"> to </span>
              {returning ? origin : target}
            </span>
            <span className="operation-ships">
              {formatNumber(totalShips)} {totalShips === 1 ? "ship" : "ships"}
            </span>
          </span>
          <span className="operation-status">
            <span className="flight-state">
              {status}
              {fleet.waveNumber ? " · Wave " + fleet.waveNumber + "/" + fleet.waveCount : ""}
              <span className="manifest-toggle">
                {isExpanded ? "Hide details" : "Details"} <ChevronDown size={16} aria-hidden />
              </span>
            </span>
            {Number.isFinite(end) && (
              <strong>
                <span className="sr-only">Time remaining </span>
                {formatTime(timeLeft)}
              </strong>
            )}
          </span>
          {exploring ? (
            <progress
              aria-label="Exploration progress"
              aria-valuetext={
                Math.max(0, Math.floor(100 * (1 - timeLeft / fleet.expeditionSeconds!))) +
                "% explored"
              }
              className="meter"
              value={Math.max(0, fleet.expeditionSeconds! - timeLeft)}
              max={fleet.expeditionSeconds}
            />
          ) : (
            !scanning && <FlightProgress key={fleet.status} fleet={fleet} now={now} />
          )}
        </span>
      </button>
      </StorageWarning>

      {isExpanded && (
        <div
          id={detailsId}
          className="manifest px-4 pb-4 border-t border-border bg-panel/50 animate-in slide-in-from-top-1 duration-200"
        >
          <div className="manifest-columns">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Ship className="w-3.5 h-3.5 text-primary" />
                <span className="text-sm font-semibold">Composition</span>
              </div>
              <div className="grid gap-2">
                {fleet.ships.map((s) => (
                  <div
                    key={s.type}
                    className="flex justify-between items-center bg-card border border-border p-2 px-3"
                  >
                    <span className="text-sm font-medium text-foreground">
                      {s.type.toLowerCase().replaceAll("_", " ")}
                    </span>
                    <span className="text-sm font-mono text-primary">{formatNumber(s.count)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Package className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-sm font-semibold">Cargo</span>
              </div>
              <div className="grid gap-2">
                {fleet.resources.length === 0 ? (
                  <div className="text-sm text-muted-foreground py-2">Hold is empty</div>
                ) : (
                  fleet.resources.map((r) => (
                    <div
                      key={r.type}
                      className="flex justify-between items-center bg-card border border-border p-2 px-3"
                    >
                      <span className="text-sm font-medium text-foreground">
                        {r.type.toLowerCase()}
                      </span>
                      <span className="text-sm font-mono text-amber-400">
                        {formatNumber(r.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
          <dl className="manifest-route">
            <FleetLocation label="Origin" point={fleet.origin} />
            <FleetLocation label="Target" point={destination} />
            {fleet.missionType === "ATTACK" && fleet.targetCommander && (
              <div>
                <dt>Opponent</dt>
                <dd>
                  <Commander profile={fleet.targetCommander} />
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
