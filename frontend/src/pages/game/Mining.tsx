import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Pickaxe, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useGame, type Planet } from "@/context/GameContext";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import { formatNumber as fmt } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import type { MapDetailPanelProps } from "./MapContextMenu";
import type { Movement } from "./FlightPaths";
import { MissionDialog } from "./MissionDialog";
import "./mining.css";

export const grades = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Regional"];
export const colors = ["#aac1cc", "#88dfa5", "#61ceff", "#cb9fff", "#ffc461", "#ff9970"];
export type Field = {
  composition: string;
  rarity: number;
  available: number;
  initial: number;
  rate: number;
  miners: number;
  commanders: number;
  depletedAt: string | null;
  depletion: number | null;
  expiresAt: string | null;
  demand: { rate: number; room: number; start: number }[];
};
const ores = ["titanium", "silicate", "isotope"] as const;
type Site = Record<(typeof ores)[number], number> & { field: Field };
type Model = { speed: number; rate: number; capacity: number };
type Hangar = { current: { type: string; count: number }[]; mining: Record<string, Model> };
export function duration(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return s >= 3600
    ? Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m"
    : s >= 60
      ? Math.floor(s / 60) + "m " + (s % 60) + "s"
      : s + "s";
}
function forecast(
  site: Site,
  planet: Planet,
  model: Model,
  maximum: number,
  manual: number | null,
  distance: number,
) {
  const { field: f } = site;
  const now = Date.now(),
    travel = Math.ceil(distance / model.speed),
    arrival = now + travel * 1000;
  const expiry = f.expiresAt ? Date.parse(f.expiresAt) : Infinity;
  const end = Math.min(expiry, arrival + (60000 * model.capacity) / model.rate);
  const available = (t: number) =>
    Math.max(
      0,
      f.available -
        f.demand.reduce(
          (sum, d) => sum + Math.min(d.room, (Math.max(0, t - d.start) * d.rate) / 60000),
          0,
        ),
    );
  const room = Math.max(
    0,
    Math.min(
      ...ores.map((k) =>
        site[k] ? ((planet.storageCapacity - planet[k]) * f.available) / site[k] : Infinity,
      ),
    ),
  );
  // A partial last hold is useful when the entire forecast haul fits at home.
  const haul = available(end) || available(arrival) / 2;
  const ships = haul <= room ? Math.ceil(haul / model.capacity) : Math.floor(room / model.capacity);
  const recommended = Math.min(maximum, Math.max(1, ships));
  const count = Math.min(manual ?? recommended, maximum);
  const load = (t: number) => Math.max(0, (count * model.rate * (t - arrival)) / 60000);
  let lo = arrival,
    hi = end;
  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2);
    if (load(mid) < available(mid)) lo = mid;
    else hi = mid;
  }
  const cargo = Math.min(count * model.capacity, Math.round(load(hi)));
  const warning =
    expiry <= arrival
      ? "Belt disperses before arrival."
      : !available(arrival)
        ? "Likely depleted on arrival. Only shared debris may remain."
        : cargo > room
          ? "Storage may overflow. Excess ore is lost."
          : cargo < count * model.capacity
            ? "Expect a partial load at current demand."
            : "";
  return {
    travel,
    count,
    cargo,
    warning,
    recommended,
    late: expiry <= arrival,
    roundTrip: 2 * travel + Math.max(0, hi - arrival) / 1000,
  };
}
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
  const { selectedPlanet: p } = useGame();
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
    model = hangar?.mining?.[ship];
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
        <img src="/assets/map/asteroid.svg" alt="" />
        <div>
          <h2 style={{ color: colors[f?.rarity ?? 0] }}>
            {f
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
