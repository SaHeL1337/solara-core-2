import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Radio, Swords, X } from "lucide-react";
import { toast } from "sonner";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import { shipArt } from "@/lib/shipArt";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import WikiLink from "@/wiki/WikiLink";
import type { MapDetailPanelProps } from "./MapContextMenu";
import { useSurveySlots } from "./useSurveySlots";
import { MissionDialog } from "./MissionDialog";

export type FrontierSite = {
  kind: "PIRATE" | "SIGNAL" | "WRECK" | "CACHE" | "VEIN";
  ends: string;
  fighters: number;
  sentinels: number;
  bulwarks?: number;
  region?: string;
  name?: string;
  reinforcement?: Omit<FrontierSite, "reinforcement" | "kind" | "ends"> & {
    at: string;
    name: string;
  };
  suggestion?: number;
  publicAt?: string;
  fluxChance?: number;
  plan?: { count: number; losses: number; replacement: number; profit: number; salvage: number };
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
  const slots = useSurveySlots(!pirate && known ? o.id : undefined);
  const inbound = movements.find((f) => f.status === "EN_ROUTE");
  const next = site.reinforcement;
  const eta = inbound ? Date.parse(inbound.arrivalTime) : now + seconds * 1000;
  const forecast = next && eta >= Date.parse(next.at) ? next : site;
  const { loot, plan } = forecast;
  const exclusive = site.publicAt ? (Date.parse(site.publicAt) - now) / 1000 : 0;
  const guards = [
    ["FIGHTER", forecast.fighters, "Fighter"],
    ["SENTINEL", forecast.sentinels, "Sentinel"],
    ["BULWARK", forecast.bulwarks ?? 0, "Bulwark"],
  ] as const;
  const intel = guards
    .filter(([, n]) => n)
    .map(([, n, label]) => n + " × " + label)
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
    if (!p || busy || slots.blocked) return;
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
      slots.reload();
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
            [{o.x}, {o.y}] · {distance.toFixed(1)} ly · {site.region}
          </span>
        </div>
        <WikiLink topic="map" section={pirate ? "pirate-raids" : "signals-and-pirates"} />
        <button aria-label="Close map details" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="selection-body mine-sheet space-y-3">
        {exclusive > 0 && (
          <strong className="text-teal-300">Your lead · public in {duration(exclusive)}</strong>
        )}
        <div className="intel-row">
          <span>{remaining > 0 ? "Disperses in" : "Site expired"}</span>
          <b>{remaining > 0 && duration(remaining)}</b>
        </div>
        {pirate && loot ? (
          <>
            {next && (
              <p className="text-sm text-amber-300">
                {next.name}{" "}
                {Date.parse(next.at) > now
                  ? "in " + duration((Date.parse(next.at) - now) / 1000)
                  : "reinforced"}
                {forecast === next
                  ? " · Showing reinforced fleet at arrival"
                  : ` · ${next.suggestion} Fighters then`}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {guards.map(
                ([k, n, label]) =>
                  n > 0 && (
                    <div className="flex items-center gap-1" key={k}>
                      <img className="w-12" src={shipArt(k)} alt="" />
                      <b>
                        {n} × {label}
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
            {plan && (
              <div className="space-y-1">
                <div className="intel-row">
                  <strong className="text-primary">{plan.count} Fighters for full loot</strong>
                  <span>{plan.losses ? plan.losses + " lost" : "No losses"}</span>
                </div>
                <div className="intel-row">
                  <span>Est. profit</span>
                  <strong className={plan.profit < 0 ? "text-red-300" : "text-teal-300"}>
                    {fmt(plan.profit)} materials
                  </strong>
                </div>
                <div className="text-sm text-muted-foreground">
                  {fmt(loot.titanium + loot.silicate + loot.isotope)} loot
                  {plan.salvage > 0 && ` + ${fmt(plan.salvage)} salvage`}
                  {plan.replacement > 0 && ` − ${fmt(plan.replacement)} replacements`}
                </div>
              </div>
            )}
            <p className="text-sm">
              {forecast.fluxChance}% chance of 1 Flux · Keeps starter protection.
            </p>
          </>
        ) : (
          <p>
            {known
              ? "First arrival decodes the signal. If a rival wins, your slot reopens immediately."
              : "Send a Scanner to find ancient data or reveal a shared target for miners or warships."}
          </p>
        )}
        {!pirate && known && <p className="text-sm text-cyan-200">{slots.label}</p>}
        {failed && <p role="alert">Couldn’t load ships. Reopen this site to retry.</p>}
        {inventory && (
          <div className="intel-row">
            <span>
              {count} {pirate ? "Fighters" : "Scanners"} idle
            </span>
            <strong>
              {pirate ? duration(seconds * 2) + " round trip" : duration(seconds) + " one way"}
            </strong>
          </div>
        )}
        {pirate && inventory && remaining > 0 && seconds >= remaining && (
          <p className="text-amber-300">
            Fighters will arrive too late. Try a faster ship or a closer planet.
          </p>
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
            disabled={!count || slots.blocked || busy || !!inbound || seconds >= remaining}
            onClick={survey}
          >
            <Radio size={16} />
            {inbound || slots.duplicate
              ? "Survey in progress"
              : seconds >= remaining
                ? "Too far away"
                : slots.blocked
                  ? "No slot available"
                  : "Survey · 1 Scanner"}
          </button>
        )}
      </footer>
      {dialog && (
        <MissionDialog
          object={o}
          distance={distance}
          mission="ATTACK"
          intel={next ? "Arrival forecast depends on fleet speed" : intel}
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
