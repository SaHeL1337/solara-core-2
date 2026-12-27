import { type ActiveConquest, conquestRole, outcome, timeLeft } from "./conquest";
import "./conquest.css";
import { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { formatNumber, formatTime } from "@/lib/utils";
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
  missionType: "ATTACK" | "MINE" | "EXPLORE" | "CONQUER" | "HOLD" | "SCAN" | "SUPPORT";
  status: "EN_ROUTE" | "RETURNING" | "HOLDING";
  scanMode?: string;
  scanSeconds?: number;
  startTime: string;
  arrivalTime: string;
  returnArrivalTime?: string;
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

export default function Dashboard() {
  const { user, selectedPlanet } = useGame();
  const [movements, setMovements] = useState<FleetMovement[]>([]);
  const [activeConquests, setActiveConquests] = useState<ActiveConquest[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Fleet filter/expand state
  const [missionFilter, setMissionFilter] = useState<MissionFilter>("ALL");
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("ALL");
  const [fleetExpanded, setFleetExpanded] = useState(false);

  // Activity feed state
  const [buildingQueue, setBuildingQueue] = useState<any[]>([]);
  const [techQueue, setTechQueue] = useState<any[]>([]);
  const [shipQueue, setShipQueue] = useState<any[]>([]);
  const [buildingConfigs, setBuildingConfigs] = useState<Record<string, any>>({});
  const [techNodes, setTechNodes] = useState<Record<string, any>>({});
  const [shipConfigs, setShipConfigs] = useState<Record<string, any>>({});
  const [now, setNow] = useState(Date.now());

  const fetchDashboardData = useCallback(async () => {
    try {
      const [movementsRes, conquestsRes] = await Promise.all([
        api.get("/fleet/movements"),
        api.get("/conquest/active"),
      ]);
      setMovements(movementsRes.data.data || []);
      setActiveConquests(conquestsRes.data.data || []);
    } catch (err) {
      console.error("Failed to fetch dashboard data", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchActivityData = useCallback(async () => {
    if (!selectedPlanet?.id) return;
    try {
      const [buildingsRes, techRes, shipsRes] = await Promise.all([
        api.get(`/buildings/buildings?planetId=${selectedPlanet.id}`),
        api.get("/techtree"),
        api.get(`/ships/ships?planetId=${selectedPlanet.id}`),
      ]);
      setBuildingQueue(buildingsRes.data.data.queue || []);
      setBuildingConfigs(buildingsRes.data.data.available || {});
      setTechQueue(techRes.data.queue || []);
      setTechNodes(techRes.data.nodes || {});
      setShipQueue(shipsRes.data.data.queue || []);
      setShipConfigs(shipsRes.data.data.available || {});
    } catch (err) {
      console.error("Failed to fetch activity data", err);
    }
  }, [selectedPlanet?.id]);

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
      { kind: "movement"; data: FleetMovement } | { kind: "conquest"; data: ActiveConquest }
    > = [];

    // Add active conquests under CONQUER or ALL
    if (directionFilter === "ALL" && (missionFilter === "ALL" || missionFilter === "CONQUER")) {
      activeConquests.forEach((c) => {
        items.push({ kind: "conquest", data: c });
      });
    }

    // The conquest links to the full fleet breakdown. Keep individual holds in mission filters.
    const targets = new Set(activeConquests.map((c) => c.spaceObjectId));
    movements.forEach((m) => {
      if (missionFilter === "ALL" && m.status === "HOLDING" && m.target && targets.has(m.target.id))
        return;
      if (missionFilter !== "ALL" && m.missionType !== missionFilter) return;
      if (directionFilter === "OUTBOUND" && m.status !== "EN_ROUTE") return;
      if (directionFilter === "INBOUND" && m.status !== "RETURNING") return;
      items.push({ kind: "movement", data: m });
    });

    return items;
  }, [movements, activeConquests, missionFilter, directionFilter]);

  const visibleOperations = fleetExpanded
    ? combinedOperations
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

  return (
    <div className="overview">
      <section className="vista">
        <span>
          {user?.displayName || user?.username} · {user?.planets.length}{" "}
          {user?.planets.length === 1 ? "planet" : "planets"}
        </span>
        <h1>{planet?.name || "Overview"}</h1>
        <Link to={"/map" + coords}>
          <Crosshair size={16} /> {planet && `[${planet.x}, ${planet.y}]`} View map{" "}
          <ArrowRight size={16} />
        </Link>
      </section>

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
              configs={shipConfigs}
              now={now}
              linkTo="/shipyard"
              type="ship"
            />
          </section>
          <section className="module">
            <h2>
              Fleet activity{" "}
              <Link to="/fleet">
                Send fleet <ArrowRight size={16} />
              </Link>
            </h2>
            {(operationCount > 0 || missionFilter !== "ALL" || directionFilter !== "ALL") && (
              <div className="flex flex-wrap gap-2 p-3">
                <select
                  aria-label="Mission"
                  value={missionFilter}
                  onChange={(e) => setMissionFilter(e.target.value as MissionFilter)}
                >
                  <option value="ALL">All missions</option>
                  {["Attack", "Mine", "Explore", "Conquer", "Hold", "Scan", "Support"].map((name) => (
                    <option value={name.toUpperCase()} key={name}>
                      {name}
                    </option>
                  ))}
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
                    op.kind === "movement" ? (
                      <FleetCard
                        key={`m-${op.data.id}`}
                        fleet={op.data}
                        isExpanded={expandedId === op.data.id}
                        toggleExpand={() => setExpandedId(expandedId === op.data.id ? null : op.data.id)}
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
                          <small>{conquestRole(op.data, user?.id)}</small>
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
          <section className="module">
            <h2>
              Production <span>Per hour</span>
            </h2>
            {planet &&
              resources.map(([key, Icon, color]) => (
                <div className="production" key={key}>
                  <span className="capitalize">
                    <Icon className={"size-5 " + color} />
                    {key}
                  </span>
                  <strong>+{formatNumber(planet.production[key])}</strong>
                </div>
              ))}
          </section>
          <DashboardStats />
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
  configs,
  now,
  linkTo,
  type,
}: {
  icon: any;
  label: string;
  queue: any[];
  configs: Record<string, any>;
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

  const start = new Date(activeItem.startedAt).getTime();
  let totalSec: number;
  let itemName: string;

  if (type === "building") {
    totalSec = activeItem.durationSec;
    const config = configs[activeItem.buildingType];
    itemName = config?.name || activeItem.buildingType;
  } else if (type === "tech") {
    totalSec = activeItem.durationSec;
    const config = configs[activeItem.nodeId];
    itemName = config?.name || activeItem.nodeId;
  } else {
    totalSec = activeItem.durationSec * (activeItem.quantity - (activeItem.completedCount || 0));
    const config = configs[activeItem.shipType];
    itemName = config?.name || activeItem.shipType;
    if (activeItem.quantity > 1) {
      itemName += ` ×${activeItem.quantity - (activeItem.completedCount || 0)}`;
    }
  }

  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  const elapsedSec =
    type === "ship" && activeItem.durationSec > 0 ? elapsed % activeItem.durationSec : elapsed;
  const progress = Math.min(100, Math.max(0, (elapsedSec / Math.max(1, totalSec)) * 100));
  const remSec = Math.max(0, totalSec - elapsedSec);

  return (
    <Link to={linkTo} className="activity">
      <Icon size={20} />
      <div className="flex-1 min-w-0">
        <strong className="block truncate">{itemName}</strong>
        <div className="text-sm text-muted-foreground">
          {label} {queue.length > 1 && `· +${queue.length - 1} queued`}
        </div>
        <div className="h-1 bg-border mt-1">
          <div className="h-full bg-primary" style={{ width: progress + "%" }} />
        </div>
      </div>
      <span className="text-primary">{formatTime(remSec)}</span>
      <ChevronRight size={18} />
    </Link>
  );
}

// ─── Fleet Card Component ─────────────────────────────────────

function FleetCard({
  fleet,
  isExpanded,
  toggleExpand,
}: {
  fleet: FleetMovement;
  isExpanded: boolean;
  toggleExpand: () => void;
}) {
  const [timeLeft, setTimeLeft] = useState<number>(0);

  useEffect(() => {
    const updateTime = () => {
      let targetTime = 0;
      if (fleet.status === "EN_ROUTE") {
        targetTime = new Date(fleet.arrivalTime).getTime();
      } else if (fleet.returnArrivalTime) {
        targetTime = new Date(fleet.returnArrivalTime).getTime();
      }
      if (targetTime === 0) {
        setTimeLeft(0);
        return;
      }
      setTimeLeft(Math.max(0, Math.floor((targetTime - Date.now()) / 1000)));
    };
    updateTime();
    const id = setInterval(updateTime, 1000);
    return () => clearInterval(id);
  }, [fleet]);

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
              : fleet.missionType.toLowerCase()}
        </strong>
        <span className="text-muted-foreground">
          {fleet.scanMode && fleet.status === "EN_ROUTE" && timeLeft <= (fleet.scanSeconds ?? 0)
            ? "Scanning · "
            : ""}
          {fleet.status === "HOLDING" ? "Holding" : formatTime(timeLeft)}
        </span>
        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span className="col-span-full flex items-center gap-2 text-sm">
          {fleet.status === "RETURNING" ? <RotateCcw size={15} /> : <ArrowRight size={15} />}
          <span className="truncate">
            {fleet.origin?.name || "Unknown"} → {fleet.target?.name || "Destroyed"}
          </span>
          <span className="ml-auto shrink-0">{formatNumber(totalShips)} ships</span>
        </span>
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
