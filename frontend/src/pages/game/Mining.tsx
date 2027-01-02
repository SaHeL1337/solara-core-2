import { useMiningSite } from "./useMiningSite";
import { Link } from "react-router-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pickaxe, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { forecast, ores } from "@/lib/miningForecast";
import { useGame } from "@/context/GameContext";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import { duration, formatNumber as fmt } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import type { MapDetailPanelProps } from "./MapContextMenu";
import type { Movement } from "./FlightPaths";
import "./mining.css";

export const grades = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Regional"];
export const colors = ["#aac1cc", "#88dfa5", "#61ceff", "#cb9fff", "#ffc461", "#ff9970"];
export type { Field } from "@/lib/miningForecast";
export type Run = Pick<
  Movement,
  | "id"
  | "resources"
  | "cargoLimit"
  | "miningRate"
  | "status"
  | "recovery"
  | "arrivalTime"
  | "returnArrivalTime"
>;
export function MiningRun({
  fleet: f,
  onRecall,
  stopAt = Infinity,
}: {
  fleet: Run;
  onRecall: () => void;
  stopAt?: number;
}) {
  const [busy, setBusy] = useState(false);
  const fullAt = Date.parse(f.arrivalTime) + (60000 * (f.cargoLimit ?? 0)) / (f.miningRate || 1);
  const amount = f.resources?.reduce((s, r) => s + r.amount, 0) ?? 0;
  async function recall() {
    setBusy(true);
    try {
      await api.post("/fleet/" + f.id + "/recall");
      toast.success("Miners returning with cargo");
      onRecall();
    } catch {
      setBusy(false);
    }
  }
  if (f.status !== "OPERATING")
    return (
      <div className="intel-row">
        <span>
          {f.status === "RETURNING"
            ? fmt(amount) + " ore returning"
            : f.recovery
              ? "Heading to debris"
              : "Your miners inbound"}
        </span>
        <b>
          {duration(
            (Date.parse(f.status === "RETURNING" ? f.returnArrivalTime! : f.arrivalTime) -
              Date.now()) /
              1000,
          )}
        </b>
      </div>
    );
  return (
    <div className="mine-run">
      <div>
        <strong>
          {f.recovery
            ? "Recovering debris"
            : "You’re mining · " + fmt(amount) + " / " + fmt(f.cargoLimit ?? 0)}
        </strong>
        <progress aria-label="Fleet cargo" value={amount} max={f.cargoLimit || 1} />
        <small>
          {f.recovery
            ? "Recovery · " + duration((Date.parse(f.arrivalTime) + 20000 - Date.now()) / 1000)
            : fmt(f.miningRate ?? 0) +
              " ore/min" +
              (stopAt < fullAt ? "" : " · full in ~" + duration((fullAt - Date.now()) / 1000))}
        </small>
      </div>
      {!f.recovery && (
        <button disabled={busy} onClick={recall}>
          Recall
        </button>
      )}
    </div>
  );
}
export function MiningPanel({
  object,
  movements,
  onClose,
  onDispatched,
  refreshTrigger,
  inventory: hangar,
  shipError,
  miningBusy: busy,
  setMiningBusy: setBusy,
}: MapDetailPanelProps) {
  const { selectedPlanet: p, user } = useGame();
  const { site, error } = useMiningSite(object.id, refreshTrigger);
  const [now, setNow] = useState(Date.now);
  const [manual, setManual] = useState<number | null>(null);
  const [type, setType] = useState("");
  // A launch may finish after another panel has replaced this one.
  const current = useRef(false);
  useLayoutEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  const f = site?.field ?? object.field;
  const countOf = (id: string) => hangar?.counts[id] ?? 0;
  const ship =
    (type && countOf(type) ? type : "") ||
    (countOf("MINER") || !countOf("EXCAVATOR") ? "MINER" : "EXCAVATOR");
  const maximum = countOf(ship),
    base = hangar?.mining?.[ship];
  const salvage =
    object.site?.kind === "WRECK" && user?.researchedNodes.some((t) => t.nodeId === "SALVAGE");
  const model = salvage && base ? { ...base, rate: base.rate * 1.5 } : base;
  const distance = p ? Math.hypot(p.x - object.x, p.y - object.y) : 0;
  const plan =
    site?.field && model && p ? forecast(site, p, model, maximum, manual, distance, now) : null;
  const runs = movements.filter((m) => m.targetId === object.id && m.missionType === "MINE");
  const ownRuns = runs.filter((m) => !m.recovery && (m.status === "EN_ROUTE" || m.status === "OPERATING"));
  const committed = f?.committed || ownRuns.length > 0;
  const expiry = f?.expiresAt ? Date.parse(f.expiresAt) : Infinity;
  const working = ownRuns.some((m) => m.status === "OPERATING");
  const stop = Math.min(f?.depletion ?? Infinity, expiry);
  const noun = ship === "MINER" ? "miner" : "excavator";
  const fleet = plan?.count ? fmt(plan.count) + " " + noun + (plan.count === 1 ? "" : "s") : "";
  const reason = error
    ? "Field unavailable. Retrying…"
    : shipError
      ? "Ship counts unavailable. Retrying…"
      : !plan
        ? "Checking flight…"
        : plan.late
          ? plan.lateReason
          : !maximum
            ? "No mining ships at home"
            : !plan.count
              ? "Select at least one ship"
              : "";
  async function dispatch() {
    if (!p || !plan?.count || busy || reason || f?.depletedAt) return;
    setBusy(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: p.id,
        targetId: object.id,
        missionType: "MINE",
        ships: { [ship]: plan.count },
      });
      toast.success("Mining fleet dispatched");
      if (current.current) onClose();
    } catch {
      // The API client shows the failure. Keep the chosen fleet for retry.
    } finally {
      onDispatched();
      setBusy(false);
    }
  }
  const action = (
    <button className="main-action" disabled={!!reason || busy} onClick={dispatch}>
      <Pickaxe size={16} aria-hidden />
      {busy ? "Sending…" : plan?.late ? "Too late" : !fleet ? "Send" :
        committed ? "Send more · " + fleet : "Send " + fleet}
    </button>
  );
  const estimate = plan && !plan.late && !!plan.count && (
    <>
      <div className="trip-line">
        <span>{duration(plan.travel)} out · {duration(plan.roundTrip)} round trip</span>
        {(f?.contested || committed || plan.left > 0) && <span>Haul ~{fmt(plan.cargo)} ore</span>}
      </div>
      {plan.warning ? (
        <p className="decision-note">{plan.warning}</p>
      ) : plan.speedOnly ? (
        <p className="decision-note">Faster collection · no extra ore</p>
      ) : plan.left > 0 ? (
        <p className="mine-limit">
          {plan.storageLimited && manual === null ? "Storage limit · " : ""}
          ~{fmt(plan.left)} ore left
        </p>
      ) : null}
    </>
  );
  return (
    <>
      <header className="selection-header">
        <img
          src={
            object.site && object.site.kind !== "VEIN"
              ? "/assets/map/wreck.svg"
              : "/assets/map/asteroid.svg"
          }
          alt=""
        />
        <div>
          <h2 style={{ color: colors[f?.rarity ?? 0] }}>
            {object.site
              ? object.name
              : f
                ? f.rarity === 5
                  ? "Massive belt"
                  : grades[f.rarity] + " · " + f.composition
                : "Asteroid"}
          </h2>
          <span>[{object.x}, {object.y}] · {distance.toFixed(1)} ly</span>
        </div>
        <WikiLink topic="mining" />
        <button aria-label="Close map details" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="selection-body mine-sheet">
        {f && (
          <>
            <div className="target-summary">
              <strong>{f.depletedAt ? "Field depleted" : fmt(f.available) + " ore left"}</strong>
              <Link to={"/mining/" + object.id}>Field details →</Link>
            </div>
            {f.depletedAt && <p>Only fleets already inbound can recover debris.</p>}
            {site && !!f.available && (
              <div className="ore-counts">
                {ores.map((k, i) => {
                  if (!site[k]) return null;
                  const Icon = [TitaniumIcon, SilicateIcon, IsotopeIcon][i];
                  return (
                    <span key={k}>
                      <Icon className="size-4" />
                      {fmt(site[k])} {k}
                    </span>
                  );
                })}
              </div>
            )}
            {!f.depletedAt && (f.contested || !working || Number.isFinite(stop)) && (
              <div className="mine-status">
                {f.contested ? (
                  <strong className="mine-rivals">
                    Contested · {fmt(f.commanders)} {f.commanders === 1 ? "commander" : "commanders"}
                  </strong>
                ) : !working && !f.fleets && (
                  <strong>Free · No miners on site</strong>
                )}
                {f.expiresAt && <span>Expires in {duration((expiry - now) / 1000)}</span>}
                {f.depletion != null && f.depletion < expiry && (
                  <span>Depletion in ~{duration((f.depletion - now) / 1000)}</span>
                )}
              </div>
            )}
            {object.site && (
              <p className="trip-line">
                {object.site.publicAt && Date.parse(object.site.publicAt) > now
                  ? "Your lead · public in " +
                    duration((Date.parse(object.site.publicAt) - now) / 1000)
                  : "Shared recovery"}{" "}
                · No debris reserve{salvage ? " · +50% salvage speed" : ""}
              </p>
            )}
            {runs.map((m) => (
              <MiningRun key={m.id} fleet={m} onRecall={onDispatched} stopAt={stop} />
            ))}
            {committed && !ownRuns.length && <strong>Your mining fleet is assigned</strong>}
            {!committed && !!f.available && estimate}
            {!!f.available && !!maximum && (
              <details className="map-options">
                <summary>Adjust mining fleet</summary>
                <div className="intel-row">
                  {countOf("EXCAVATOR") && countOf("MINER") ? (
                    <select
                      aria-label="Mining ship"
                      value={ship}
                      onChange={(e) => {
                        setType(e.target.value);
                        setManual(null);
                      }}
                    >
                      <option value="MINER">Miners</option>
                      <option value="EXCAVATOR">Excavators</option>
                    </select>
                  ) : (
                    <label htmlFor="rigs">{ship === "MINER" ? "Miners" : "Excavators"}</label>
                  )}
                  <input
                    id="rigs"
                    aria-label="Mining ship count"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={maximum}
                    value={plan?.count || ""}
                    placeholder="0"
                    onChange={(e) => setManual(Math.max(0, Math.floor(+e.target.value)))}
                  />
                </div>
                <div className="rig-buttons">
                  <button aria-pressed={manual === null} onClick={() => setManual(null)}>
                    Auto
                  </button>
                  {[25, 50, 75, 100].map((n) => (
                    <button key={n} onClick={() => setManual(Math.ceil((maximum * n) / 100))}>
                      {n === 100 ? "Max" : n + "%"}
                    </button>
                  ))}
                </div>
                {committed && estimate}
                {committed && plan && !plan.late && action}
              </details>
            )}
          </>
        )}
      </div>
      {!f?.depletedAt && (!committed || reason) && (
        <footer className="selection-actions">
          {reason && <p role="status">{reason}</p>}
          {hangar && !maximum ? (
            <Link to="/shipyard">Build miners →</Link>
          ) : !committed || plan?.late ? action : null}
        </footer>
      )}
    </>
  );
}
