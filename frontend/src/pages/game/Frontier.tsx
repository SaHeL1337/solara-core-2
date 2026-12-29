import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Radio, Swords, X } from "lucide-react";
import { toast } from "sonner";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration } from "@/lib/utils";
import { shipArt } from "@/lib/shipArt";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import WikiLink from "@/wiki/WikiLink";
import type { MapDetailPanelProps } from "./MapContextMenu";
import { MissionDialog } from "./MissionDialog";

export type FrontierSite = {
  kind: "PIRATE" | "SIGNAL" | "WRECK" | "CACHE" | "VEIN";
  ends: string;
  fighters: number;
  sentinels: number;
  suggestion?: number;
  loot?: { titanium: number; silicate: number; isotope: number };
};
type Hangar = {
  current: { type: string; count: number }[];
  available: Record<string, { distancePerSecond: number }>;
};

export function FrontierPanel({
  object: o,
  onDispatched,
  onClose,
  movements,
  refreshTrigger,
}: MapDetailPanelProps) {
  const { selectedPlanet: p, user } = useGame();
  const [inventory, setInventory] = useState<Hangar>();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [failed, setFailed] = useState(false);
  const site = o.site!;
  const pirate = site.kind === "PIRATE";
  const ship = pirate ? "FIGHTER" : "SCANNER";
  const count = inventory?.current.find((s) => s.type === ship)?.count ?? 0;
  const distance = p ? Math.hypot(o.x - p.x, o.y - p.y) : 0;
  const seconds = Math.ceil(distance / (inventory?.available[ship]?.distancePerSecond || 1));
  const remaining = (Date.parse(site.ends) - now) / 1000;
  const known = user?.researchedNodes.some((t) => t.nodeId === "PROSPECTING");
  const inbound = movements.find((f) => f.status === "EN_ROUTE");
  const loot = site.loot;
  const guards = [
    ["FIGHTER", site.fighters],
    ["SENTINEL", site.sentinels],
  ] as const;
  const intel = guards
    .filter(([, n]) => n)
    .map(([k, n]) => n + " × " + (k === "FIGHTER" ? "Fighter" : "Sentinel"))
    .join(" · ");
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!p) return;
    const controller = new AbortController();
    setFailed(false);
    api
      .get("/ships/ships?planetId=" + p.id, { signal: controller.signal })
      .then((r) => setInventory(r.data.data))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [p?.id, refreshTrigger]);
  async function survey() {
    if (!p || busy) return;
    setBusy(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: p.id,
        targetId: o.id,
        missionType: "EXPLORE",
        ships: { SCANNER: 1 },
      });
      toast.success("Scanner dispatched. Check Messages for the survey.");
      onDispatched();
    } catch (error: any) {
      toast.error(error.response?.data?.error ?? "Survey failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="selection-header">
        <img src={"/assets/map/" + (pirate ? "pirate" : "signal") + ".svg"} alt="" />
        <div>
          <h2 className={pirate ? "text-orange-300" : "text-cyan-200"}>{o.name}</h2>
          <span>
            [{o.x}, {o.y}] · {distance.toFixed(1)} ly
          </span>
        </div>
        <WikiLink topic="map" />
        <button aria-label="Close map details" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="selection-body mine-sheet space-y-3">
        <div className="intel-row">
          <span>{remaining > 0 ? "Disperses in" : "Site expired"}</span>
          <b>{remaining > 0 && duration(remaining)}</b>
        </div>
        {pirate && loot ? (
          <>
            <div className="flex items-center gap-4">
              {guards.map(
                ([k, n]) =>
                  n > 0 && (
                    <div className="flex items-center gap-1" key={k}>
                      <img className="w-12" src={shipArt(k)} alt="" />
                      <b>
                        {n} × {k === "FIGHTER" ? "Fighter" : "Sentinel"}
                      </b>
                    </div>
                  ),
              )}
            </div>
            <div className="ore-counts">
              <span title="Titanium">
                <TitaniumIcon className="size-4" />
                {loot.titanium}
              </span>
              <span title="Silicate">
                <SilicateIcon className="size-4" />
                {loot.silicate}
              </span>
              <span title="Isotope">
                <IsotopeIcon className="size-4" />
                {loot.isotope}
              </span>
            </div>
            <p>
              {site.suggestion && (
                <>
                  Send <strong>{site.suggestion} Fighters</strong> to carry all loot after
                  losses.{" "}
                </>
              )}
              Raiding pirates keeps your attack protection.
            </p>
          </>
        ) : (
          <p>
            The first Scanner to arrive decodes this signal. Find ancient data or reveal a shared
            target for miners or warships.
          </p>
        )}
        {failed && <p role="alert">Couldn’t load ships. Reopen this site to retry.</p>}
        {inventory && (
          <div className="intel-row">
            <span>
              {count} {pirate ? "Fighters" : "Scanners"} idle
            </span>
            <strong>{duration(seconds)} one way</strong>
          </div>
        )}
        {inbound && (
          <div className="intel-row">
            <span>Your fleet arrives in</span>
            <strong>{duration(Math.max(0, (Date.parse(inbound.arrivalTime) - now) / 1000))}</strong>
          </div>
        )}
      </div>
      <footer className="selection-actions">
        {pirate ? (
          <button
            className="main-action"
            disabled={!p || remaining <= 0}
            onClick={() => setDialog(true)}
          >
            <Swords size={16} />
            Plan raid
          </button>
        ) : !known ? (
          <Link to="/techtree" state={{ reviewNodeId: "PROSPECTING" }}>
            Research Prospecting · 1 Flux →
          </Link>
        ) : inventory && !count && !inbound ? (
          <Link to="/shipyard">Build a Scanner →</Link>
        ) : (
          <button
            className="main-action"
            disabled={!count || busy || !!inbound || seconds >= remaining}
            onClick={survey}
          >
            <Radio size={16} />
            {inbound
              ? "Survey in progress"
              : seconds >= remaining
                ? "Too far away"
                : "Survey · 1 Scanner"}
          </button>
        )}
      </footer>
      {dialog && (
        <MissionDialog
          object={o}
          distance={distance}
          mission="ATTACK"
          intel={intel}
          onClose={() => setDialog(false)}
          onSent={() => {
            setDialog(false);
            onDispatched();
            toast.success("Raid launched");
          }}
        />
      )}
    </>
  );
}
