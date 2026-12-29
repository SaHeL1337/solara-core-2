import { flightLeg } from "@/lib/flightLeg";
import { Rename } from "./Names";
import { TradeActivity } from "./freight/Activity";
import { useQueueFinish } from "./useQueueFinish";
import { DefenseAlerts, useDefense } from "@/components/game/DefenseAlerts";
import { orderProgress } from "@/lib/shipProduction";
import { useProduction } from "./useProduction";
import { type ActiveConquest, conquestRole, outcome, timeLeft } from "./conquest";
import "./conquest.css";
import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { buildingArt } from "@/lib/buildingArt";
import { useGame, type Planet } from "@/context/GameContext";
import { duration, formatNumber, formatTime } from "@/lib/utils";
import {
  ChevronRight,
  ChevronDown,
  Target,
  Pickaxe,
  Map as MapIcon,
  ArrowRight,
  RotateCcw,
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
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import "./overview.css";
import { DashboardStats } from "./DashboardStats";

import { RiftAlerts } from "./RiftStatus";
// ─── Types ────────────────────────────────────────────────────

type FleetMovement = {
  id: string;
  waveNumber?: number;
  waveCount?: number;
  guardUntil?: string;
  siegeId?: string;
  targetOwner?: string;
  missionType: "ATTACK" | "MINE" | "EXPLORE" | "CONQUER" | "HOLD" | "SCAN" | "SUPPORT";
  miningRate?: number;
  cargoLimit?: number;
  recovery?: boolean;
  targetX?: number | null;
  targetY?: number | null;
  status: "OPERATING" | "EN_ROUTE" | "RETURNING" | "HOLDING";
  scanMode?: string;
  scanSeconds?: number;
  startTime: string;
  arrivalTime: string;
  returnArrivalTime?: string;
  departedAt?: string;
  origin?: { id: string; name: string; x: number; y: number } | null;
  target?: { type?: string; id: string; name: string; x: number; y: number } | null;
  ships: { type: string; count: number }[];
  resources: { type: string; amount: number }[];
};

type MissionFilter = "ALL" | "ATTACK" | "MINE" | "EXPLORE" | "CONQUER" | "HOLD" | "SCAN" | "SUPPORT";
type DirectionFilter = "ALL" | "OUTBOUND" | "INBOUND";

const FLEET_COLLAPSED_COUNT = 4;
const resources = [
  ["titanium", TitaniumIcon, "text-chart-2"],
  ["silicate", SilicateIcon, "text-chart-3"],
  ["isotope", IsotopeIcon, "text-chart-4"],
] as const;

const Colony = lazy(() => import("./colony/Colony"));
function useDesktop() {
  const [desktop, setDesktop] = useState(() => matchMedia("(min-width: 1001px)").matches);
  useEffect(() => {
    const media = matchMedia("(min-width: 1001px)");
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}
export default function Dashboard() {
  const desktop = useDesktop();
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
  const pageSize = 25;
  const pages = Math.ceil(combinedOperations.length / pageSize);
  const page = Math.max(0, Math.min(fleetPage, pages - 1));
  const visibleOperations = fleetExpanded
    ? combinedOperations.slice(page * pageSize, (page + 1) * pageSize)
    : combinedOperations.slice(0, FLEET_COLLAPSED_COUNT);
  const hiddenCount = combinedOperations.length - visibleOperations.length;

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

  const banner = (
    <section className="vista">
      <span>
        {user?.displayName || user?.username} · {user?.planets.length}{" "}
        {user?.planets.length === 1 ? "planet" : "planets"}
      </span>
      <div className="planet-heading">
        <h1>{planet?.name || "Overview"}</h1>
        {planet && <Rename name={planet.name} planetId={planet.id} />}
      </div>
      <Link to={"/map" + coords}>
        <Crosshair size={16} /> {planet && `[${planet.x}, ${planet.y}]`} View map{" "}
        <ArrowRight size={16} />
      </Link>
    </section>
  );
  return (
    <div className="overview">
      <DefenseAlerts now={now} />
      {desktop && planet && Object.keys(buildingConfigs).length ? (
        <Suspense fallback={banner}>
          <Colony
            planet={planet}
            buildings={buildingConfigs}
            queue={buildingQueue}
            departures={departures}
          />
        </Suspense>
      ) : (
        banner
      )}
      <RiftAlerts />
      <div className="overview-columns">
        <div className="space-y-4 min-w-0">
          <section className="module">
            <h2>Planet activity</h2>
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
          {planet?.trading && planet.trading.total > 0 && (
            <TradeActivity key={planet.id} activity={planet.trading} now={now} />
          )}
          <section className="module scroll-mt-24" id="fleet-activity">
            <h2>
              Fleet activity{" "}
              <Link to="/fleet">
                Send fleet <ArrowRight size={16} />
              </Link>
            </h2>
            {(operationCount > 1 || missionFilter !== "ALL" || directionFilter !== "ALL") && (
              <div className="flex flex-wrap gap-2 p-3">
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
            {combinedOperations.length === 0 ? (
              <p className="flex items-center gap-3 p-5 text-muted-foreground">
                <Ship size={21} />
                {operationCount ? "No matching missions" : "No active missions"}
              </p>
            ) : (
              <>
                <div className="grid gap-2">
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
                            {conquestRole(op.data, user?.id)} · {op.data.totalHoldingPopulation}{" "}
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
                      onClick={() => setFleetPage(page - 1)}
                    >
                      Previous
                    </button>
                    <span>
                      {page + 1} / {pages}
                    </span>
                    <button
                      className="control"
                      disabled={page + 1 >= pages}
                      onClick={() => setFleetPage(page + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
                {combinedOperations.length > FLEET_COLLAPSED_COUNT && (
                  <button
                    onClick={() => setFleetExpanded(!fleetExpanded)}
                    className="w-full mt-2 py-2.5 flex items-center justify-center gap-2 bg-panel border border-secondary hover:border-border text-subtle hover:text-muted-foreground transition-all text-sm font-bold uppercase tracking-widest"
                  >
                    {fleetExpanded ? (
                      <>
                        <ChevronsUp className="w-4 h-4" />
                        Collapse
                      </>
                    ) : (
                      <>
                        <ChevronsDown className="w-4 h-4" />
                        Show {hiddenCount} More Operation{hiddenCount !== 1 ? "s" : ""}
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </section>
        </div>

        <div className="space-y-4 min-w-0">
          {planet && <ProductionPanel key={planet.id} planet={planet} now={now} />}
          {user?.analysis && (
            <Link to="/wiki/mining#discoveries" className="module block px-5 py-3">
              <div className="flex items-center justify-between gap-2">
                <strong>Ore analysis</strong>
                <span className="text-primary">+1 Flux</span>
              </div>
              <progress
                aria-label="Ore analysis"
                className="w-full h-2 accent-amber-400"
                value={user.analysis.points}
                max={user.analysis.target}
              />
              <div className="text-sm text-muted-foreground">
                {formatNumber(user.analysis.points / 2)} / {formatNumber(user.analysis.target / 2)}{" "}
                ore equivalents · All planets
              </div>
            </Link>
          )}
          <DashboardStats />
        </div>
      </div>
    </div>
  );
}

function signedRate(value: number) {
  return (value > 0 ? "+" : "") + formatNumber(value);
}

function ProductionPanel({ planet, now }: { planet: Planet; now: number }) {
  const [open, setOpen] = useState<keyof Planet["production"] | null>(null);
  const snapshot = useMemo(() => Date.now(), [planet]);
  const elapsedHours = Math.max(0, now - snapshot) / 3600000;

  return (
    <section className="module">
      <h2>
        Production <span>Per hour</span>
      </h2>
      {resources.map(([key, Icon, color]) => {
        const rate = planet.production[key];
        const detail = planet.productionBreakdown?.[key];
        const expanded = key === open;
        const full = planet[key] + rate * elapsedHours >= planet.storageCapacity - (planet.marketRoom?.[key] ?? 0);
        return (
          <div className="production-row" key={key}>
            <button
              type="button"
              className="production"
              disabled={!detail}
              aria-expanded={expanded}
              aria-controls={expanded ? "output-" + key : undefined}
              onClick={() => setOpen(expanded ? null : key)}
            >
              <span className="capitalize">
                <Icon className={"size-5 " + color} />
                {key}
              </span>
              <strong>{signedRate(rate)}</strong>
              {detail && <ChevronDown size={16} aria-hidden />}
            </button>
            {expanded && detail && (
              <div id={"output-" + key} className="production-detail">
                <Link to="/buildings" className="flex items-center gap-3 hover:text-primary">
                  <img src={buildingArt(detail.type, detail.level)} width="52" height="46" alt="" />
                  <div className="grow">
                    {detail.name}
                    <div className="text-muted-foreground">
                      {detail.level ? "Level " + detail.level : "Build to start production"}
                    </div>
                  </div>
                  {detail.level > 0 ? (
                    <span className="text-chart-4">{signedRate(detail.base)}</span>
                  ) : (
                    <ChevronRight size={16} aria-hidden />
                  )}
                </Link>
                {detail.sources.length > 0 && (
                  <dl>
                    {detail.sources.map(({ label, percent, amount }) => (
                      <div key={label}>
                        <dt>
                          {label} <span className="text-muted-foreground">{signedRate(percent)}%</span>
                        </dt>
                        <dd className={amount < 0 ? "text-red-400" : "text-chart-4"}>
                          {signedRate(amount)}
                        </dd>
                      </div>
                    ))}
                    <div className="border-t pt-2 font-semibold">
                      <dt>Total per hour</dt>
                      <dd>{signedRate(rate)}</dd>
                    </div>
                  </dl>
                )}
                {rate > 0 && full && (
                  <p className="text-primary">
                    Storage full · Spend {key} or upgrade Storage to collect more.
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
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
        <Icon size={20} />
        <strong>{label}</strong>
        <span className="ml-auto text-muted-foreground">Idle</span>
        <ChevronRight size={18} />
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
    const elapsed = Math.max(0, Math.floor((now - Date.parse(activeItem.startedAt)) / 1000));
    progress = Math.min(100, (elapsed / Math.max(1, activeItem.durationSec)) * 100);
    remSec = Math.max(0, activeItem.durationSec - elapsed);
  }

  return (
    <Link to={linkTo} className="activity">
      <Icon size={20} />
      <div className="flex-1 min-w-0">
        <strong className="block truncate">{itemName}</strong>
        <div className="text-sm text-muted-foreground">
          {label} {queue.length > 1 && `· +${queue.length - 1} queued`}
        </div>
        <div
          className="h-1 bg-border mt-1"
          role="progressbar"
          aria-label={label + " progress"}
          aria-valuenow={Math.floor(progress)}
        >
          <div className="h-full bg-primary" style={{ width: progress + "%" }} />
        </div>
      </div>
      <span className="text-primary tabular-nums">
        {activeItem.pausedAt ? "Paused" : type === "ship" && !remSec ? "Finishing" : formatTime(remSec)}
      </span>
      <ChevronRight size={18} />
    </Link>
  );
}

function FlightProgress({ fleet, now }: { fleet: FleetMovement; now: number }) {
  const leg = flightLeg(fleet, now);
  if (!leg) return null;
  const percent = leg.progress * 100;
  const label = leg.returning ? "Return flight" : "Outbound flight";
  return (
    <span className="flight-progress" data-return={leg.returning}
      role="progressbar" aria-label={label} aria-valuenow={Math.floor(percent)}
      title={label + " · " + Math.floor(percent) + "%"}>
      <span style={{ width: percent + "%" }} />
    </span>
  );
}

function earliest(fleets: FleetMovement[], field: "arrivalTime" | "returnArrivalTime") {
  return fleets.reduce<FleetMovement | undefined>((next, f) =>
    !next || Date.parse(f[field]!) < Date.parse(next[field]!) ? f : next, undefined);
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
    <Link to={url} className="activity mining-row">
      <Pickaxe size={19} />
      <div className="min-w-0 flex-1">
        <div className="mine-heading">
          <strong>
            {first.target?.name ?? "Depleted field"} [{x}, {y}]
          </strong>
          <span>
            {formatNumber(ships)} {ships === 1 ? "ship" : "ships"}
          </span>
        </div>
        {capacity > 0 && (
          <div className="mine-load">
            <div>
              <strong>
                {formatNumber(loaded)} / {formatNumber(capacity)} ore
              </strong>
              <b>{Math.floor((loaded * 100) / capacity)}%</b>
            </div>
            <progress aria-label="Mining holds filled" max={capacity} value={loaded} />
            <div>
              <span>+{formatNumber(rate)}/min</span>
              {Number.isFinite(nextFull) && (
                <span>
                  {working.length > 1 ? "Next hold full" : "Full"}{" "}
                  {nextFull > now ? "in ~" + countdown(nextFull) : "soon"}
                </span>
              )}
            </div>
          </div>
        )}
        {outbound.length + recovering.length + returning.length > 0 && (
          <div className="mine-transit">
            {outboundLeg && (
              <div>
                <span>{outbound.length > 1 ? outbound.length + " outbound · next" : "Outbound"}</span>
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
                <span>{returning.length > 1 ? "Next " : ""}{countdown(Date.parse(returningLeg.returnArrivalTime!))}</span>
                <FlightProgress key={returningLeg.id} fleet={returningLeg} now={now} />
              </div>
            )}
          </div>
        )}
      </div>
      <ChevronRight size={17} />
    </Link>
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
  const scanning = fleet.scanMode && !returning &&
    (fleet.status === "OPERATING" || (leg && now >= leg.end));
  const deadline = fleet.status === "HOLDING" ? fleet.guardUntil : returning
    ? fleet.returnArrivalTime : fleet.arrivalTime;
  const end = scanning ? Date.parse(fleet.arrivalTime) : leg?.end ?? Date.parse(deadline ?? "");
  const timeLeft = Math.max(0, Math.ceil((end - now) / 1000));
  const origin = fleet.origin?.name || "Unknown";
  const target = fleet.target?.name || "Destroyed";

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

  return (
    <div
      className={`bg-card border transition-all ${isExpanded ? "border-primary/40" : "border-border hover:border-input"}`}
    >
      <button className="mission" onClick={toggleExpand} aria-expanded={isExpanded}>
        <strong>
          {missionIcon}
          {fleet.scanMode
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
                    : fleet.missionType.toLowerCase()}
        </strong>
        <span className="text-muted-foreground">
          {scanning ? "Scanning · " : returning ? "Returning · " : ""}
          {Number.isFinite(end) ? formatTime(timeLeft) : "Holding"}
        </span>
        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span className="col-span-full flex items-center gap-2 text-sm">
          {fleet.status === "RETURNING" ? <RotateCcw size={15} /> : <ArrowRight size={15} />}
          <span className="truncate">
            {returning ? target : origin} → {returning ? origin : target}
          </span>
          {fleet.waveNumber && <span className="shrink-0 text-muted-foreground">Wave {fleet.waveNumber}/{fleet.waveCount}</span>}
          <span className="ml-auto shrink-0">{formatNumber(totalShips)} {totalShips===1?"ship":"ships"}</span>
        </span>
        {!scanning && <FlightProgress key={fleet.status} fleet={fleet} now={now} />}
      </button>

      {isExpanded && (
        <div className="px-4 pb-4 border-t border-border bg-panel/50 animate-in slide-in-from-top-1 duration-200">
          <div className="grid md:grid-cols-2 gap-6 mt-4">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Ship className="w-3.5 h-3.5 text-primary" />
                <span className="text-sm font-bold text-primary tracking-widest uppercase">
                  Composition
                </span>
              </div>
              <div className="grid gap-2">
                {fleet.ships.map((s) => (
                  <div
                    key={s.type}
                    className="flex justify-between items-center bg-card border border-border p-2 px-3"
                  >
                    <span className="text-sm font-bold text-foreground uppercase tracking-wider">
                      {s.type}
                    </span>
                    <span className="text-sm font-mono text-primary">{formatNumber(s.count)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Package className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-sm font-bold text-amber-400 tracking-widest uppercase">Cargo</span>
              </div>
              <div className="grid gap-2">
                {fleet.resources.length === 0 ? (
                  <div className="text-sm text-subtle font-bold uppercase italic py-2">
                    Hold is empty
                  </div>
                ) : (
                  fleet.resources.map((r) => (
                    <div
                      key={r.type}
                      className="flex justify-between items-center bg-card border border-border p-2 px-3"
                    >
                      <span className="text-sm font-bold text-foreground uppercase tracking-wider">
                        {r.type}
                      </span>
                      <span className="text-sm font-mono text-amber-400">{formatNumber(r.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
          <div className="mt-5 pt-3 border-t border-border flex justify-between items-center text-sm text-subtle font-bold uppercase tracking-widest">
            <div className="flex gap-4">
              <span>
                Origin:{" "}
                <span className="text-muted-foreground">
                  {fleet.origin ? `${fleet.origin.x}, ${fleet.origin.y}` : "Unknown"}
                </span>
              </span>
              <span>
                Target:{" "}
                <span className="text-muted-foreground">
                  {fleet.target ? `${fleet.target.x}, ${fleet.target.y}` : "Destroyed"}
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
