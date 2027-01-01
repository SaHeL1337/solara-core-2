import { ModelImage } from "@/components/game/ModelImage";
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
import { useRaidEstimate } from "./SiegePlanner";
import { sum } from "./battlePlan";
import { pirateArt } from "./pirateArt";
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
export function FrontierPanel({
  object: o,
  onDispatched,
  onClose,
  movements,
  inventory,
  shipError,
}: MapDetailPanelProps) {
  const { selectedPlanet: p, user } = useGame();
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState("");
  const site = o.site!;
  const pirate = site.kind === "PIRATE";
  const ship = pirate ? "FIGHTER" : "SCANNER";
  const count = inventory?.counts[ship] ?? 0;
  const distance = p ? Math.hypot(o.x - p.x, o.y - p.y) : 0;
  const seconds = Math.ceil(distance / (inventory?.available[ship]?.distancePerSecond || 1));
  const remaining = (Date.parse(site.ends) - now) / 1000;
  const known = user?.researchedNodes.some((t) => t.nodeId === "PROSPECTING");
  const slots = useSurveySlots(!pirate && known ? o.id : undefined);
  const inbound = movements.find((f) => f.status === "EN_ROUTE");
  const next = site.reinforcement;
  const eta = now + seconds * 1000;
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
  const late = !!inventory && seconds >= remaining;
  const full = plan?.count ?? forecast.suggestion ?? 0;
  const sendCount = Math.min(count, full);
  const partial = pirate && !!sendCount && sendCount < full;
  const estimate = useRaidEstimate(forecast, partial && !late ? { FIGHTER: sendCount } : {});
  const result = estimate?.result;
  const amount = loot ? sum(loot) : 0;
  const cargo = partial ? sum(result?.loot ?? {}) : amount + (plan?.salvage ?? 0);
  const profit = partial ? result?.raid?.profit : plan?.profit;
  const losses = partial ? sendCount - sum(result?.attackerRemaining ?? {}) : plan?.losses;
  function launchBlock() {
    if (remaining <= 0) return "Site expired";
    if (shipError) return "Cannot check ships. Retrying…";
    if (!p) return "Choose an origin planet";
    if (!inventory) return "Checking ships…";
    if (inbound)
      return (
        "Fleet already on the way · arrives in " +
        duration((Date.parse(inbound.arrivalTime) - now) / 1000)
      );
    if (late)
      return "Too late · " + duration(seconds) + " flight, only " + duration(remaining) + " left";
    if (!pirate && !known) return "Research Prospecting to survey signals";
    if (!count) return pirate ? "No Fighters at home" : "No Scanners at home";
    if (!pirate) return slots.blocked ? slots.label : "";
    if (!full) return "Choose a fleet to preview this battle";
    if (partial && !result) return estimate?.error ?? "Checking a smaller raid…";
    if (partial && !result?.attackerWon)
      return "Defeat expected with " + count + " Fighters. Try a mixed fleet.";
    if (profit === undefined || profit < 0) return "Check the losses in Plan raid before sending.";
    return "";
  }
  const block = launchBlock();
  async function launch() {
    if (!p || busy || block) return;
    setBusy(true);
    setError("");
    try {
      await api.post("/fleet/dispatch", {
        originId: p.id,
        targetId: o.id,
        missionType: pirate ? "ATTACK" : "EXPLORE",
        ships: { [ship]: pirate ? sendCount : 1 },
        expectedOutpost: pirate ? (forecast.name ?? o.name) : undefined,
      });
      toast.success(
        pirate ? "Raid launched" : "Scanner dispatched. Check Messages for the survey.",
      );
      onDispatched();
    } catch (e: any) {
      setError(e.response?.data?.error ?? "Dispatch failed. Try again.");
    } finally {
      if (!pirate) slots.reload();
      setBusy(false);
    }
  }
  return (
    <>
      <header className="selection-header">
        <img
          src={"/assets/map/" + (pirate ? pirateArt(site.suggestion) : "signal") + ".svg"}
          alt=""
        />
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
      <div className="selection-body mine-sheet">
        {exclusive > 0 && (
          <strong className="text-teal-300">Your lead · public in {duration(exclusive)}</strong>
        )}
        {pirate && loot ? (
          <>
            <div className="target-summary">
              <div>
                <small>{late || partial || !count || inbound ? "Target" : "Recommended"}</small>
                <strong>{full ? full + " Fighters for full loot" : "Plan a raid"}</strong>
              </div>
              <div>
                <small>At home</small>
                <strong>{inventory ? fmt(count) : "…"}</strong>
              </div>
            </div>
            {next && (
              <p className="decision-note">
                {forecast === next
                  ? "Showing reinforced fleet at arrival · " + next.name
                  : next.name +
                    " in " +
                    duration((Date.parse(next.at) - now) / 1000) +
                    " · " +
                    next.suggestion +
                    " Fighters then"}
              </p>
            )}
            {partial && !late && (
              <p className="decision-note">
                {full - count} Fighters short
                {result?.attackerWon
                  ? " · Sending " + count + " would bring back " + fmt(cargo) + " materials."
                  : ""}
              </p>
            )}
            {!late && !!plan && profit !== undefined && (!partial || result?.attackerWon) && (
              <div className="target-summary">
                <div>
                  <small>Est. profit</small>
                  <strong className={profit < 0 ? "text-red-300" : "text-chart-4"}>
                    {fmt(profit)} materials
                  </strong>
                </div>
                <div>
                  <small>Expected losses</small>
                  <strong>
                    {losses} {losses === 1 ? "Fighter" : "Fighters"}
                  </strong>
                </div>
              </div>
            )}
            <div className="trip-line">
              <span>
                {inventory
                  ? duration(seconds) + " out · " + duration(seconds * 2) + " round trip"
                  : "Checking flight…"}
              </span>
              <span>Disperses in {duration(remaining)}</span>
            </div>
            <details className="map-options">
              <summary>Defenders & loot · {forecast.fluxChance}% chance of 1 Flux</summary>
              <div className="flex flex-wrap gap-3">
                {guards.map(
                  ([k, n, label]) =>
                    n > 0 && (
                      <div className="flex items-center gap-1" key={k}>
                        <ModelImage className="w-10" src={shipArt(k)} alt="" />
                        {n} × {label}
                      </div>
                    ),
                )}
              </div>
              <div className="ore-counts">
                <span>
                  <TitaniumIcon className="size-4" />
                  {fmt(loot.titanium)} titanium
                </span>
                <span>
                  <SilicateIcon className="size-4" />
                  {fmt(loot.silicate)} silicate
                </span>
                <span>
                  <IsotopeIcon className="size-4" />
                  {fmt(loot.isotope)} isotope
                </span>
              </div>
              {plan && (
                <p>
                  Full raid · {fmt(amount)} loot + {fmt(plan.salvage)} salvage −{" "}
                  {fmt(plan.replacement)} replacements
                </p>
              )}
              <p>Keeps starter protection.</p>
            </details>
          </>
        ) : (
          <>
            <div className="target-summary">
              <div>
                <small>Survey with 1 Scanner</small>
                <strong>{inventory ? duration(seconds) + " flight" : "Checking flight…"}</strong>
              </div>
              <div>
                <small>Signal fades in</small>
                <strong>{duration(remaining)}</strong>
              </div>
            </div>
            <p>First arrival wins materials, Flux or a lead on a new site.</p>
            {inventory && (
              <p className="trip-line">
                {count} Scanners at {p?.name}
              </p>
            )}
          </>
        )}
      </div>
      <footer className="selection-actions">
        {(error || block) && <p role="status">{block || error}</p>}
        {pirate ? (
          <>
            {!count && inventory ? (
              <Link to="/shipyard">Build Fighters →</Link>
            ) : (
              <button className="main-action" disabled={busy || !!block} onClick={launch}>
                <Swords size={16} />
                {busy
                  ? "Sending…"
                  : late
                    ? "Too late"
                    : partial
                      ? "Raid · " + sendCount + " Fighters"
                      : full
                        ? "Raid · " + full + " Fighters"
                        : "Raid"}
              </button>
            )}
            <button disabled={!p || remaining <= 0 || busy} onClick={() => setDialog(true)}>
              Plan raid
            </button>
          </>
        ) : !known ? (
          <Link to="/techtree" state={{ reviewNodeId: "PROSPECTING" }}>
            Research Prospecting · 1 Flux →
          </Link>
        ) : inventory && !count && !inbound ? (
          <Link to="/shipyard">Build a Scanner →</Link>
        ) : (
          <button className="main-action" disabled={!!block || busy} onClick={launch}>
            <Radio size={16} />
            {busy
              ? "Sending…"
              : inbound || slots.duplicate
                ? "Survey in progress"
                : late
                  ? "Too far away"
                  : slots.blocked
                    ? "Survey busy"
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
