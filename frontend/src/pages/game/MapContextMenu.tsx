import { FrontierPanel, type FrontierSite } from "./Frontier";
import {Commander} from "./Commander";
import { MiningPanel, type Field } from "./Mining";
import { Intelligence, ScanDialog, ScanCountdown, type Intel } from "./Scanning";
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
  WifiHigh,
  X,
  Orbit,
  Compass,
  Timer,
  Crown,
  Shield,
  Tag as TagIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import api from "@/lib/api";
import { formatNumber } from "@/lib/utils";
import { useGame } from "@/context/GameContext";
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
  commander?: { key:string; npc: boolean; name: string; planets: number };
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

export interface MapDetailPanelProps {
  operation?: import("./RiftStatus").Rift;
  object: SpaceObject;
  movements: Movement[];
  refreshTrigger: number;
  onDispatched: () => void;
  onClose: () => void;
}

export function MapDetailPanel(props: MapDetailPanelProps) {
  const {selectedPlanet}=useGame();
  if(props.object.type==="site" && props.object.site) return <FrontierPanel key={props.object.id+selectedPlanet?.id+props.object.site.kind} {...props}/>;
  return props.object.type === "asteroid" ? (
    <MiningPanel key={props.object.id} {...props} />
  ) : (
    <ObjectPanel {...props} />
  );
}
function ObjectPanel({
  operation,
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

  const [scannersAvailable, setScannersAvailable] = useState<number | null>(null);
  const [scanReport, setScanReport] = useState<Intel>();

  const distance = selectedPlanet
    ? Math.sqrt(Math.pow(object.x - selectedPlanet.x, 2) + Math.pow(object.y - selectedPlanet.y, 2))
    : 0;

  useEffect(() => {
    if (selectedPlanet && isPlanet) {
      api
        .get(`/ships/ships?planetId=${selectedPlanet.id}`)
        .then((res) => {
          const data = res.data.data;
          const ships = data.current;
          if (isPlanet) {
            const scanner = ships.find((s: any) => s.type === "SCANNER");
            setScannersAvailable(scanner ? scanner.count : 0);
          }
        })
        .catch((err) => console.error(err));
    }
  }, [object.id, isPlanet, selectedPlanet?.id, revision, refreshTrigger]);

  useEffect(() => {
    if (!isPlanet || !selectedPlanet) return;
    const controller = new AbortController();
    api
      .get("/map/objects/" + object.id + "/report", { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const r = data.data;
        setScanReport(r?.data ? { ...r.data, createdAt: r.createdAt } : undefined);
      })
      .catch(() => {
        if (!controller.signal.aborted) setScanReport(undefined);
      });
    return () => controller.abort();
  }, [isPlanet, object.id, object.owner, object.scanStatus, selectedPlanet?.id, refreshTrigger]);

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

  const [scanning, configure] = useState(false);
  const pending = movements.find(
    (m) =>
      m.missionType === "SCAN" &&
      ["EN_ROUTE", "OPERATING"].includes(m.status) &&
      m.targetId === object.id,
  );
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
          <h2>{object.name}</h2>
          <span>
            {object.system && object.system.name + " · "}[{object.x}, {object.y}]{" "}
            {selectedPlanet && <> · {distance.toFixed(1)} ly</>}
          </span>
        </div>
        <WikiLink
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
        {selectedPlanet && (
          <div className="sheet-extras">
            <div className="intel-row">
              <span>Origin</span>
              <strong>
                {selectedPlanet.name} [{selectedPlanet.x}, {selectedPlanet.y}]
              </strong>
            </div>
            {isPlanet && !isSelf && (
              <div className="intel-row">
                <span>Available probes</span>
                <strong>{scannersAvailable ?? "…"}</strong>
              </div>
            )}
            {userPlanet && object.housing && (
              <div className="intel-row">
                <span>Population</span>
                <strong>
                  {formatNumber(object.housing.free)} / {formatNumber(object.housing.capacity)}
                </strong>
              </div>
            )}
          </div>
        )}
        {isPlanet && (
          <div className="intel-row">
            <span>
              {object.commander && !isSelf ? <Commander profile={object.commander}/> : ownershipLabels[control]}
            </span>
            {!isSelf && <span>{pending ? <ScanCountdown fleet={pending} /> : intel}</span>}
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

        {isPlanet && !isSelf && scanReport && <Intelligence report={scanReport} />}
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
          {object.wormhole ? (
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
              {user && user.planets.length > 1 && (
                <button onClick={() => navigate("/trading?tab=transport&to=" + encodeURIComponent(object.id))}>
                  <Truck size={16} /> Send resources
                </button>
              )}
              {selectedPlanet?.id !== object.id && (
                <button onClick={() => setMission("SUPPORT")}>
                  <Shield size={16} /> {object.conquest?.isActive ? "Break siege" : "Guard · 30 min"}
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
          ) : object.type === "anomaly" ? (
            <button className="main-action" onClick={() => setMission("EXPLORE")}>
              <Compass size={16} /> Explore
            </button>
          ) : (
            <>
              {isPlanet && (
                <button
                  className={!occupied ? "main-action" : ""}
                  disabled={!scannersAvailable || !!pending}
                  onClick={() => configure(true)}
                >
                  <WifiHigh size={16} />{" "}
                  {pending
                    ? "Scanning…"
                    : scannersAvailable === 0
                      ? "No probes"
                      : scanReport?.failed
                        ? "Retry scan"
                        : "Scan"}
                </button>
              )}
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
                    className={occupied || !isPlanet ? "main-action" : ""}
                    onClick={() => setMission("ATTACK")}
                  >
                    <Crosshair size={16} /> Attack
                  </button>
                  <button disabled={object.conquest?.isActive} onClick={() => setMission("CONQUER")}>
                    <Crown size={16} /> {object.owner === "SYSTEM" ? "Colonize" : "Conquer"}
                  </button>
                </>
              )}
            </>
          )}
        </footer>
      )}
      {scanning && !object.protected && selectedPlanet && !isSelf && !!scannersAvailable && !pending && (
        <ScanDialog
          origin={selectedPlanet}
          target={object}
          available={scannersAvailable}
          report={scanReport}
          onClose={() => configure(false)}
          onSent={() => {
            configure(false);
            setRevision((r) => r + 1);
            onDispatched();
          }}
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

function FleetActivityItem({ fleet }: { fleet: any }) {
  const [timeLeft, setTimeLeft] = useState<number>(0);

  useEffect(() => {
    const updateTime = () => {
      let targetTime = 0;
      if (["EN_ROUTE", "OPERATING"].includes(fleet.status)) {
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
        <span className="text-[13px] font-bold tracking-normal">
          {fleet.scanMode ?? fleet.missionType} {fleet.scanMode ? "scan" : "mission"}
          {fleet.waveNumber && " · Wave " + fleet.waveNumber + "/" + fleet.waveCount}
        </span>
        <span className="text-[13px] font-mono font-semibold uppercase tracking-wide opacity-80">
          {["EN_ROUTE", "OPERATING"].includes(fleet.status)
            ? fleet.scanMode && timeLeft <= fleet.scanSeconds
              ? "Scanning"
              : "En Route"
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
