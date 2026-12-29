import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Pickaxe, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { forecast, ores, type Model, type Site } from "@/lib/miningForecast";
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
type Hangar = { current: { type: string; count: number }[]; mining: Record<string, Model> };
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
      toast.error("Couldn’t recall this fleet. Check its status.");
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
            (Date.parse(f.status === "RETURNING" ? f.returnArrivalTime! : f.arrivalTime) - Date.now()) /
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
}: MapDetailPanelProps) {
  const { selectedPlanet: p, user } = useGame();
  const [site, setSite] = useState<Site>();
  const [hangar, setHangar] = useState<Hangar>();
  const [manual, setManual] = useState<number | null>(null);
  const [type, setType] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    setManual(null);
    setHangar(undefined);
    setType("");
  }, [p?.id]);
  useEffect(() => {
    let stopped = false;
    async function refresh() {
      try {
        const [a, b] = await Promise.all([
          api.get("/map/objects/" + object.id + "/resources"),
          p && api.get("/ships/ships?planetId=" + p.id),
        ]);
        if (!stopped) {
          setSite(a.data.data);
          setHangar(b?.data.data);
          setError(false);
        }
      } catch {
        if (!stopped) setError(true);
      }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [object.id, p?.id, refreshTrigger]);
  const f = site?.field ?? object.field;
  const countOf = (id: string) => hangar?.current.find((s) => s.type === id)?.count ?? 0;
  const ship = type || (countOf("MINER") || !countOf("EXCAVATOR") ? "MINER" : "EXCAVATOR");
  const maximum = countOf(ship),
    base = hangar?.mining?.[ship];
  const salvage = f?.composition==="Salvage" && user?.researchedNodes.some(t=>t.nodeId==="SALVAGE");
  const model = salvage && base ? {...base,rate: Math.round(base.rate*1.5)} : base;
  const distance = p ? Math.hypot(p.x - object.x, p.y - object.y) : 0;
  const plan = site?.field && model && p ? forecast(site, p, model, maximum, manual, distance) : null;
  const runs = movements.filter((m) => m.targetId === object.id && m.missionType === "MINE");
  async function dispatch() {
    if (!p || !plan?.count || busy) return;
    setBusy(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: p.id,
        targetId: object.id,
        missionType: "MINE",
        ships: { [ship]: plan.count },
      });
      setHangar(undefined);
      setManual(null);
      toast.success("Mining fleet dispatched");
      onDispatched();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Dispatch failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="selection-header">
        <img src={object.site && object.site.kind!=="VEIN"?"/assets/map/wreck.svg":"/assets/map/asteroid.svg"} alt="" />
        <div>
          <h2 style={{ color: colors[f?.rarity ?? 0] }}>
            {object.site ? object.name : f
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
      <div className="selection-body mine-sheet space-y-3">
        {object.site && <p>
          {object.site.publicAt && Date.parse(object.site.publicAt) > Date.now()
            ? "Your lead · public in " + duration((Date.parse(object.site.publicAt) - Date.now()) / 1000)
            : "Shared recovery"} · No debris reserve{salvage?" · +50% salvage speed":""}
        </p>}
        {error && <p role="alert">Field unavailable. Retrying…</p>}
        {f && (
          <>
            <div>
              <div className="intel-row">
                <strong>{f.depletedAt ? "Debris" : fmt(f.available) + " ore"}</strong>
                <span>
                  {f.expiresAt &&
                  !f.depletedAt &&
                  (!f.depletion || Date.parse(f.expiresAt) < f.depletion)
                    ? "Disperses in " + duration((Date.parse(f.expiresAt) - Date.now()) / 1000)
                    : f.depletion
                      ? "~" + duration((f.depletion - Date.now()) / 1000) + " left"
                      : f.depletedAt
                        ? "Inbound fleets only"
                        : f.demand.length === 1
                          ? "1 fleet"
                          : f.demand.length + " fleets"}
                </span>
              </div>
              <progress max={f.initial || 1} value={f.available} />
              {site && !!f.available && (
                <div className="ore-counts">
                  {ores.map((k, i) => {
                    const Icon = [TitaniumIcon, SilicateIcon, IsotopeIcon][i];
                    return (
                      <span key={k} title={k}>
                        <Icon className="size-4" />
                        {fmt(site[k])}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
            {!!f.miners && (
              <div className="intel-row">
                <span>
                  {f.miners} mining · {f.commanders} {f.commanders === 1 ? "player" : "players"}
                </span>
                <strong>{fmt(f.rate)}/min</strong>
              </div>
            )}
            {runs.map((m) => (
              <MiningRun
                key={m.id}
                fleet={m}
                onRecall={onDispatched}
                stopAt={Math.min(
                  f.depletion ?? Infinity,
                  f.expiresAt ? Date.parse(f.expiresAt) : Infinity,
                )}
              />
            ))}
            {!!f.available && plan && (
              <>
                <div>
                  <div className="intel-row">
                    <label htmlFor="rigs">
                      {countOf("EXCAVATOR") ? (
                        <select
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
                        "Miners"
                      )}{" "}
                      · {maximum} idle
                    </label>
                    <input
                      id="rigs"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={maximum}
                      value={plan.count || ""}
                      placeholder="0"
                      onChange={(e) => setManual(Math.max(0, Math.floor(+e.target.value)))}
                    />
                  </div>
                  {!!maximum && (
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
                  )}
                </div>
                {!!plan.count && (
                  <div>
                    <div className="intel-row">
                      <span>Est. haul</span>
                      <strong>~{fmt(plan.cargo)} ore</strong>
                    </div>
                    <div className="intel-row">
                      <span>{duration(plan.travel)} out</span>
                      <span>{duration(plan.roundTrip)} round trip</span>
                    </div>
                    {plan.warning && <p className="text-amber-300">{plan.warning}</p>}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
      {!!f?.available && (
        <footer className="selection-actions">
          <button
            className="main-action"
            disabled={error || busy || !plan?.count || plan.late}
            onClick={dispatch}
          >
            <Pickaxe size={16} />
            {!plan
              ? "Checking…"
              : !maximum
                ? "None idle"
                : (runs.some((m) => m.status !== "RETURNING") ? "Send more" : "Mine") +
                  " (" +
                  plan.count +
                  ")"}
          </button>
          <button onClick={() => setDialog(true)}>Plan fleet</button>
        </footer>
      )}
      {dialog && (
        <MissionDialog
          object={object}
          mission="MINE"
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
