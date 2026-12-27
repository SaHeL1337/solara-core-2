import { ownership, ownershipLabels, type PlanetType } from "@/lib/planets";
import "./conquest.css";
import type { StarInfo, SystemInfo } from "./SolarSystem";
import { MissionDialog } from "./MissionDialog";
import type { Mission } from "./Fleet";
import type { Movement } from "./FlightPaths";
import { markerArt } from "./MapMarker";
import {
  Crosshair,
  Pickaxe,
  ShieldAlert,
  WifiHigh,
  Factory,
  X,
  Orbit,
  Compass,
  Swords,
  Timer,
  Crown,
  Shield,
  Tag as TagIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import { formatNumber } from "@/lib/utils";
import { useGame } from "@/context/GameContext";
import { toast } from "sonner";

export type SpaceObject = {
  id: string;
  type: "planet" | "asteroid" | "anomaly" | "wormhole" | "star";
  star?: StarInfo;
  system?: SystemInfo;
  name: string;
  x: number;
  y: number;
  size: number;
  owner?: string;
  planetType?: PlanetType;
  titanium?: number;
  silicate?: number;
  isotope?: number;
  scanStatus?: "success" | "failed" | "unscanned";
  wormhole?: {
    threatLevel: number;
    isClosed: boolean;
  };
  conquest?: {
    isActive: boolean;
    progress: number;
    conquestPoints?: number;
    conquestPointsRequired?: number;
    initiatorId?: string;
  };
};

interface MapDetailPanelProps {
  operation?: import("./RiftStatus").Rift;
  object: SpaceObject;
  movements: Movement[];
  refreshTrigger: number;
  onDispatched: () => void;
  onClose: () => void;
}

const BUILDING_LABELS: Record<string, string> = {
  TITANIUM_MINE: "Titanium Mine",
  SILICATE_MINE: "Silicate Mine",
  ISOTOPE_COLLECTOR: "Isotope Collector",
  SHIPYARD: "Shipyard",
  SHIELD_GENERATOR: "Shield Gen",
  HOUSING_BLOCK: "Housing",
  GOVERNMENT_BUILDING: "Government",
  STORAGE: "Storage",
  TRADING_HUB: "Trading Hub",
};

export function MapDetailPanel({
  operation,
  object,
  movements,
  refreshTrigger,
  onDispatched,
  onClose,
}: MapDetailPanelProps) {
  const navigate = useNavigate();
  const [mission, setMission] = useState<Mission | null>(null);
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const { selectedPlanet, user, refreshUser, selectPlanet } = useGame();
  const [showMapTagsDropdown, setShowMapTagsDropdown] = useState(false);

  const isAsteroid = object.type === "asteroid";
  const isPlanet = object.type === "planet";

  const [resources, setResources] = useState({
    titanium: object.titanium || 0,
    silicate: object.silicate || 0,
    isotope: object.isotope || 0,
  });

  const [minersAvailable, setMinersAvailable] = useState<number | null>(null);
  const [minerCapacity, setMinerCapacity] = useState<number>(1000);
  const [scannersAvailable, setScannersAvailable] = useState<number | null>(null);
  const [scanReport, setScanReport] = useState<any>(null);

  const distance = selectedPlanet
    ? Math.sqrt(Math.pow(object.x - selectedPlanet.x, 2) + Math.pow(object.y - selectedPlanet.y, 2))
    : 0;

  useEffect(() => {
    if (isAsteroid) {
      api
        .get(`/map/objects/${object.id}/resources`)
        .then((res) => setResources(res.data.data))
        .catch((err) => console.error("Failed to fetch asteroid resources", err));
    }
  }, [object.id, isAsteroid, refreshTrigger]);

  useEffect(() => {
    if (selectedPlanet && (isPlanet || isAsteroid)) {
      api
        .get(`/ships/ships?planetId=${selectedPlanet.id}`)
        .then((res) => {
          const data = res.data.data;
          const ships = data.current;
          if (isAsteroid) {
            const miner = ships.find((s: any) => s.type === "MINER");
            setMinersAvailable(miner ? miner.count : 0);
            const availableModels = data.available;
            if (availableModels?.["MINER"]) {
              setMinerCapacity(availableModels["MINER"].capacity || 1000);
            }
          }
          if (isPlanet) {
            const scanner = ships.find((s: any) => s.type === "SCANNER");
            setScannersAvailable(scanner ? scanner.count : 0);
          }
        })
        .catch((err) => console.error(err));
    }
  }, [object.id, isAsteroid, isPlanet, selectedPlanet?.id, revision, refreshTrigger]);

  useEffect(() => {
    if (isPlanet && selectedPlanet) {
      api
        .get(`/map/objects/${object.id}/report`)
        .then((res) => {
          if (res.data.data) {
            const reportDb = res.data.data;
            if (reportDb.data) {
              setScanReport({
                ...reportDb.data,
                createdAt: reportDb.createdAt,
              });
            }
          }
        })
        .catch((err) => {
          if (err.response?.status !== 404) {
            console.error("Failed to fetch scan report", err);
          }
        });
    }
  }, [isPlanet, object.id, selectedPlanet?.id, refreshTrigger]);

  const totalRes = resources.titanium + resources.silicate + resources.isotope;
  const requiredMiners = Math.ceil(totalRes / minerCapacity);
  const maximum = Math.max(0, Math.min(requiredMiners, minersAvailable || 0));

  const validToSend = Math.min(quantity ?? maximum, maximum);
  const control = ownership(object.owner, user?.id);
  const isSelf = isPlanet && control === "own";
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

  const scanAmount = Math.min(5, scannersAvailable || 0);
  const quickDispatch = async (type: "MINE" | "SCAN") => {
    const count = type === "MINE" ? validToSend : scanAmount;
    if (!selectedPlanet || !count || busy) return;
    setBusy(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: selectedPlanet.id,
        targetId: object.id,
        missionType: type,
        ships: type === "MINE" ? { MINER: count } : { SCANNER: count },
      });
      toast.success(
        `Sent ${count} ${type === "MINE" ? "miner" : "probe"}${count === 1 ? "" : "s"} to ${object.name}`,
      );
      if (type === "MINE") setMinersAvailable((prev) => Math.max(0, (prev ?? 0) - count));
      else setScannersAvailable((prev) => Math.max(0, (prev ?? 0) - count));
      onDispatched();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Dispatch failed");
    } finally {
      setBusy(false);
    }
  };
  const occupied = isPlanet && control !== "empty";
  const closed = object.wormhole?.isClosed;
  const intel = isPlanet
    ? isSelf
      ? "Your colony"
      : scanReport
        ? scanReport.failed
          ? "Scan intercepted"
          : "Scanned " + formatScanAge(scanReport.createdAt)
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
          <h2>{isAsteroid ? "Asteroid Field" : object.name}</h2>
          <span>
            {object.system && object.system.name + " · "}[{object.x}, {object.y}]{" "}
            {selectedPlanet && <> · {distance.toFixed(1)} ly</>}
          </span>
        </div>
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
        {selectedPlanet && (
          <div className="sheet-extras">
            <div className="intel-row">
              <span>Origin</span>
              <strong>
                {selectedPlanet.name} [{selectedPlanet.x}, {selectedPlanet.y}]
              </strong>
            </div>
            {isAsteroid && (
              <div className="intel-row">
                <span>Cargo capacity</span>
                <strong>{formatNumber(minerCapacity * validToSend)}</strong>
              </div>
            )}
            {isPlanet && !isSelf && (
              <div className="intel-row">
                <span>Available probes</span>
                <strong>{scannersAvailable ?? "…"}</strong>
              </div>
            )}
            {userPlanet && (
              <div className="intel-row">
                <span>Population</span>
                <strong>
                  {formatNumber(userPlanet.population)} / {formatNumber(userPlanet.populationCapacity)}
                </strong>
              </div>
            )}
          </div>
        )}
        {isPlanet && (
          <div className="intel-row">
            <span>{ownershipLabels[control]}</span>
            {!isSelf && (
              <span>
                {movements.some(
                  (m) => m.missionType === "SCAN" && m.status === "EN_ROUTE" && m.targetId === object.id,
                )
                  ? "Scanning…"
                  : intel}
              </span>
            )}
          </div>
        )}
        {userPlanet && (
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
                {!userTags.length && <button onClick={() => navigate("/tags")}>Create a tag</button>}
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
        {/* Resources — for asteroids, always show; for planets, show from scan report */}
        {isAsteroid && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <ResourceCard
                icon={TitaniumIcon}
                label="Titanium"
                value={resources.titanium}
                color="text-chart-2"
              />
              <ResourceCard
                icon={SilicateIcon}
                label="Silicate"
                value={resources.silicate}
                color="text-chart-3"
              />
              <ResourceCard
                icon={IsotopeIcon}
                label="Isotope"
                value={resources.isotope}
                color="text-chart-4"
              />
            </div>
            <div className="miner-control">
              <label htmlFor="miners">Miners</label>
              <input
                id="miners"
                type="range"
                min={maximum ? 1 : 0}
                max={maximum}
                disabled={maximum < 2}
                value={validToSend}
                onChange={(e) => setQuantity(+e.target.value)}
              />
              <input
                type="number"
                aria-label="Miner count"
                min={1}
                max={maximum}
                disabled={!maximum}
                value={validToSend || ""}
                placeholder="0"
                onChange={(e) => setQuantity(Math.max(0, Math.floor(+e.target.value)))}
              />
              <button onClick={() => setQuantity(null)} disabled={!maximum}>
                Max
              </button>
            </div>
          </>
        )}

        {/* Scan Report — planet intel */}
        {isPlanet && scanReport && (
          <>
            {scanReport.failed ? (
              <Section title="Scan Report">
                <div className="bg-red-950/20 border border-red-900/40 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-red-400">
                    <ShieldAlert className="size-4 animate-pulse" />
                    <span className="text-sm font-bold tracking-normal">Scan Intercepted</span>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    Scanner probes were destroyed by planetary defenses.
                  </p>
                  {scanReport.losses > 0 && (
                    <div className="text-[13px] text-red-500 font-mono">
                      Losses: {scanReport.losses} SCANNER{scanReport.losses > 1 ? "s" : ""}
                    </div>
                  )}
                </div>
              </Section>
            ) : (
              <>
                {/* Scanned Resources */}
                <Section title="Resources">
                  <div className="grid grid-cols-3 gap-2">
                    <ResourceCard
                      icon={TitaniumIcon}
                      label="Titanium"
                      value={scanReport.resources?.titanium || 0}
                      color="text-chart-2"
                    />
                    <ResourceCard
                      icon={SilicateIcon}
                      label="Silicate"
                      value={scanReport.resources?.silicate || 0}
                      color="text-chart-3"
                    />
                    <ResourceCard
                      icon={IsotopeIcon}
                      label="Isotope"
                      value={scanReport.resources?.isotope || 0}
                      color="text-chart-4"
                    />
                  </div>
                </Section>

                {/* Structures */}
                {scanReport.buildings?.length > 0 && (
                  <Section title="Structures" icon={Factory}>
                    <div className="space-y-1">
                      {scanReport.buildings.map((b: any) => (
                        <div
                          key={b.type}
                          className="flex items-center justify-between py-1.5 px-3 bg-panel border border-secondary hover:border-border transition-colors"
                        >
                          <span className="text-[13px] text-muted-foreground font-medium">
                            {BUILDING_LABELS[b.type] || b.type.replace(/_/g, " ")}
                          </span>
                          <span className="text-sm font-mono font-bold text-primary">Lv. {b.level}</span>
                        </div>
                      ))}
                    </div>
                  </Section>
                )}

                {/* Garrison */}
                {scanReport.shipsOnPlanet?.length > 0 && (
                  <Section title="Garrison" icon={Swords} iconColor="text-red-400">
                    <div className="space-y-1">
                      {scanReport.shipsOnPlanet.map((s: any) => (
                        <div
                          key={s.type}
                          className="flex items-center justify-between py-1.5 px-3 bg-panel border border-secondary hover:border-border transition-colors"
                        >
                          <span className="text-[13px] text-muted-foreground font-medium">{s.type}</span>
                          <span className="text-sm font-mono font-bold text-red-400">
                            ×{formatNumber(s.count)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </Section>
                )}
              </>
            )}
          </>
        )}

        {object.wormhole && (
          <div className="intel-row">
            <span>{closed ? "Closed" : (operation?.phase ?? "Active")}</span>
            {!closed && (
              <span className="threat-level">
                Threat{" "}
                {Array.from({ length: 5 }, (_, i) => (
                  <i key={i} data-lit={i < object.wormhole!.threatLevel} />
                ))}
              </span>
            )}
          </div>
        )}
        {operation && (
          <>
            <div className="intel-row">
              <span>{Math.floor(operation.progress * 100)}% sealed</span>
              <strong>{operation.pool} Flux pool</strong>
            </div>
            <div className="intel-row">
              <span>{operation.power} strength</span>
              <span>{operation.radius ? operation.radius + " ly radius" : "No raids"}</span>
            </div>
            {operation.raids.map((r) => (
              <div key={r.id} className="intel-row">
                Raid targeting {r.target.name}
              </div>
            ))}
          </>
        )}
        {/* Active Fleet Activities */}
        {movements.length > 0 && (
          <Section title="Active Fleets" icon={Timer}>
            <div className="space-y-2">
              {movements.map((m) => (
                <FleetActivityItem key={m.id} fleet={m} />
              ))}
            </div>
          </Section>
        )}
      </div>

      {!closed && (
        <footer className="selection-actions">
          {isAsteroid ? (
            <>
              <button
                className="main-action"
                disabled={busy || !validToSend}
                onClick={() => quickDispatch("MINE")}
              >
                <Pickaxe size={16} />{" "}
                {minersAvailable === 0
                  ? "No miners"
                  : totalRes === 0
                    ? "Depleted"
                    : "Mine (" + validToSend + ")"}
              </button>
              <button onClick={() => setMission("MINE")}>Plan fleet</button>
            </>
          ) : object.wormhole ? (
            <>
              <button className="main-action" disabled={closed} onClick={() => setMission("HOLD")}>
                Join operation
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
              {selectedPlanet?.id !== object.id && (
                <button onClick={() => setMission("HOLD")}>
                  <Shield size={16} /> Hold
                </button>
              )}
            </>
          ) : object.type === "anomaly" ? (
            <button className="main-action" onClick={() => setMission("EXPLORE")}>
              <Compass size={16} /> Explore
            </button>
          ) : (
            <>
              {isPlanet && (
                <button
                  className={!occupied ? "main-action" : ""}
                  disabled={!scanAmount || busy}
                  onClick={() => quickDispatch("SCAN")}
                >
                  <WifiHigh size={16} />{" "}
                  {scannersAvailable === 0 ? "No probes" : "Scan (" + scanAmount + ")"}
                </button>
              )}
              <button
                className={occupied || !isPlanet ? "main-action" : ""}
                onClick={() => setMission("ATTACK")}
              >
                <Crosshair size={16} /> Attack
              </button>
              <button disabled={object.conquest?.isActive} onClick={() => setMission("CONQUER")}>
                <Crown size={16} /> Conquer
              </button>
              <button onClick={() => setMission("HOLD")}>
                <Shield size={16} /> Hold
              </button>
            </>
          )}
        </footer>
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

function Section({
  title,
  icon: Icon,
  iconColor,
  children,
}: {
  title: string;
  icon?: any;
  iconColor?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-2">
        {Icon && <Icon className={`size-3 ${iconColor || "text-subtle"}`} />}
        <span className="text-[13px] font-bold uppercase tracking-[0.15em] text-subtle">{title}</span>
      </div>
      {children}
    </div>
  );
}

function ResourceCard({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: any;
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <Icon className={`size-4 ${color}`} />
      <span className={`text-[13px] font-bold break-all ${color}`}>
        {formatNumber(Math.floor(value))}
      </span>
      <span className="text-[13px] font-bold tracking-normal text-subtle">{label}</span>
    </div>
  );
}

function FleetActivityItem({ fleet }: { fleet: any }) {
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
        <span className="text-[13px] font-bold tracking-normal">{fleet.missionType} Mission</span>
        <span className="text-[13px] font-mono font-semibold uppercase tracking-wide opacity-80">
          {fleet.status === "EN_ROUTE"
            ? "En Route"
            : fleet.status === "HOLDING"
              ? "Holding"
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

function formatScanAge(createdAtStr: string): string {
  const date = new Date(createdAtStr);
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.max(0, Math.floor(diffMs / 60000));

  if (diffMins < 1) return "<1m";
  if (diffMins < 60) return `${diffMins}m`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d`;
}
