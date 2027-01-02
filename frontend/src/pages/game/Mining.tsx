import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Pickaxe, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { forecast, ores, type Site } from "@/lib/miningForecast";
import { useGame } from "@/context/GameContext";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import { duration, formatNumber as fmt } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import type { MapDetailPanelProps } from "./MapContextMenu";
import type { Movement } from "./FlightPaths";
import { MissionDialog } from "./MissionDialog";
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
            ? fmt(amount) + " returning"
            : f.recovery
              ? "Heading to debris"
              : "Miners inbound"}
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
          {f.recovery ? "Recovering debris" : fmt(amount) + " / " + fmt(f.cargoLimit ?? 0)}
        </strong>
        <progress aria-label="Fleet cargo" value={amount} max={f.cargoLimit || 1} />
        <small>
          {f.recovery
            ? "Recovery · " + duration((Date.parse(f.arrivalTime) + 20000 - Date.now()) / 1000)
            : fmt(f.miningRate ?? 0) +
              (stopAt < fullAt ? "/min · field ends in ~" : "/min · full in ~") +
              duration((Math.min(stopAt, fullAt) - Date.now()) / 1000)}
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
}: MapDetailPanelProps) {
  const { selectedPlanet: p, user } = useGame();
  const [site, setSite] = useState<Site>();
  const [now, setNow] = useState(Date.now);
  const [manual, setManual] = useState<number | null>(null);
  const [type, setType] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const { data } = await api.get("/map/objects/" + object.id + "/resources", {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setSite(data.data);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [object.id, refreshTrigger]);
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
  const shared = f?.contested;
  const short = plan && manual === null && !plan.storageLimited && plan.needed > maximum;
  const stop = Math.min(
    f?.depletion ?? Infinity,
    f?.expiresAt ? Date.parse(f.expiresAt) : Infinity,
  );
  const noun = ship === "MINER" ? "Miner" : "Excavator";
  const reason = error
    ? "Field unavailable. Retrying…"
    : shipError
      ? "Ship counts unavailable. Retrying…"
      : !plan
        ? "Checking flight…"
        : plan.late
          ? "Too late · Disperses before arrival"
          : !maximum
            ? "No mining ships at home"
            : !plan.count
              ? "Select at least one ship"
              : "";
  async function dispatch() {
    if (!p || !plan?.count || busy || reason) return;
    setBusy(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: p.id,
        targetId: object.id,
        missionType: "MINE",
        ships: { [ship]: plan.count },
      });
      setManual(null);
      toast.success("Mining fleet dispatched");
      onDispatched();
    } catch {
      // The API client shows the failure. Keep the chosen fleet for retry.
    } finally {
      setBusy(false);
    }
  }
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
          <Link className="text-primary text-sm" to={"/mining/" + object.id}>
            [{object.x}, {object.y}] · {distance.toFixed(1)} ly · Details →
          </Link>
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
              <div>
                <small>
                  {f.depletedAt
                    ? "Field depleted"
                    : shared
                      ? "Contested"
                      : ownRuns.length
                        ? "Your mining operation"
                        : "Available now"}
                </small>
                <strong>{f.depletedAt ? "Debris" : fmt(f.available) + " ore"}</strong>
              </div>
              {plan && !!f.available && (
                <div>
                  <small>Estimated haul</small>
                  <strong className="text-chart-4">~{fmt(plan.cargo)} ore</strong>
                </div>
              )}
            </div>
            {f.depletedAt && <p>Only fleets already inbound can recover debris.</p>}
            {plan && !!f.available && (
              <>
                <div className="trip-line">
                  <span>
                    {duration(plan.travel)} out · {duration(plan.roundTrip)} round trip
                  </span>
                  {Number.isFinite(stop) && <span>~{duration((stop - now) / 1000)} left</span>}
                </div>
                {plan.late ? null : plan.onArrival === 0 ? (
                  <p className="decision-note">
                    Likely depleted before arrival.{" "}
                    {object.site ? "No debris reserve." : "You may only get a share of the debris."}
                  </p>
                ) : (
                  <>
                    {!!f.demand.length && (
                      <p className={shared ? "decision-note" : "trip-line"}>
                        {shared
                          ? "Other commanders are mining here. "
                          : "Your fleets are committed here. "}
                        ~{fmt(plan.onArrival)} ore at arrival.
                      </p>
                    )}
                    {maximum > 0 && (
                      <p className={short ? "decision-note" : "trip-line"}>
                        {short ? (
                          <>
                            {fmt(maximum)} of {fmt(plan.needed)} {noun}s available
                          </>
                        ) : (
                          <>
                            {manual !== null
                              ? "Custom fleet"
                              : plan.storageLimited
                                ? "Limited by storage"
                                : "Recommended"}{" "}
                            · {fmt(plan.count)} of {fmt(maximum)} {noun}
                            {maximum !== 1 ? "s" : ""}
                          </>
                        )}
                        {plan.left > 0 && (
                          <>
                            {" "}
                            · ~{fmt(plan.left)} ore left{" "}
                            {f.expiresAt &&
                            now + (plan.roundTrip - plan.travel) * 1000 >= Date.parse(f.expiresAt)
                              ? "at expiry"
                              : "when you leave"}
                          </>
                        )}
                      </p>
                    )}
                    {plan.warning && <p className="decision-note">{plan.warning}</p>}
                  </>
                )}
              </>
            )}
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
            {!!f.available && (
              <details className="map-options">
                <summary>
                  Field details · {f.fleets} working {f.fleets === 1 ? "fleet" : "fleets"}
                </summary>
                <progress aria-label="Ore remaining" max={f.initial || 1} value={f.available} />
                <div className="intel-row">
                  <span>
                    {f.miners} mining · {f.commanders} {f.commanders === 1 ? "commander" : "commanders"}
                  </span>
                  <strong>{fmt(f.rate)}/min</strong>
                </div>
                <Link to={"/mining/" + object.id}>View fleets and depletion forecast →</Link>
              </details>
            )}
            {!!f.available && plan && (maximum > 0 || countOf("EXCAVATOR") > 0) && (
              <details className="map-options">
                <summary>Adjust mining fleet</summary>
                <div className="intel-row">
                  {countOf("EXCAVATOR") ? (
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
                    <label htmlFor="rigs">Miners</label>
                  )}
                  <input
                    id="rigs"
                    aria-label="Mining ship count"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={maximum}
                    value={plan.count || ""}
                    placeholder="0"
                    onChange={(e) => setManual(Math.max(0, Math.floor(+e.target.value)))}
                  />
                </div>
                <div className="rig-buttons">
                  <button aria-pressed={manual === null} onClick={() => setManual(null)}>
                    Auto {plan.recommended}
                  </button>
                  {[25, 50, 75, 100].map((n) => (
                    <button key={n} onClick={() => setManual(Math.ceil((maximum * n) / 100))}>
                      {n === 100 ? "Max" : n + "%"}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </div>
      {!f?.depletedAt && (
        <footer className="selection-actions">
          {reason && <p role="status">{reason}</p>}
          {hangar && !countOf("MINER") && !countOf("EXCAVATOR") ? (
            <Link to="/shipyard">Build miners →</Link>
          ) : (
            <button className="main-action" disabled={!!reason || busy} onClick={dispatch}>
              <Pickaxe size={16} />
              {busy
                ? "Sending…"
                : plan?.late
                  ? "Too late"
                  : !plan?.count
                    ? "Mine"
                    : (ownRuns.length ? "Send more" : "Mine") + " (" + plan.count + ")"}
            </button>
          )}
          <button onClick={() => setDialog(true)}>Plan fleet</button>
        </footer>
      )}
      {dialog && (
        <MissionDialog
          object={object}
          mission="MINE"
          initialShips={plan?.count ? { [ship]: plan.count } : undefined}
          distance={distance}
          intel="Mining"
          onClose={() => setDialog(false)}
          onSent={() => {
            setDialog(false);
            onDispatched();
          }}
        />
      )}
    </>
  );
}
