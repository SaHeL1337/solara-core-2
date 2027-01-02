import { miningDeadline } from "@/lib/miningForecast";
import { ModelImage } from "@/components/game/ModelImage";
import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Compass, ChevronDown, Pickaxe, Swords } from "lucide-react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import { shipArt } from "@/lib/shipArt";

type Fleet = Record<string, number>;
type Choice = { id: string; name: string; minutes: number; risk: string; ships: Fleet };
type Plan = {
  pod: number;
  ships: { type: string; name: string; count: number; seconds: number; capacity: number }[];
  choices: Choice[];
  busyUntil: number | null;
  changes: number;
  playerClass: string;
  condition: string;
  hint: string;
};
const role: Record<string, string> = {
  SCANNER: "Finds & safety · up to 5",
  FIGHTER: "Escort",
  BATTLESHIP: "Heavy escort",
  SENTINEL: "Light escort",
  BULWARK: "Armored escort",
  DREADNOUGHT: "Heavy escort",
  MINER: "Recovery",
  EXCAVATOR: "Heavy recovery",
};
const bonus: Record<string, string> = {
  Harvester: "+15% recovery, up to hold capacity",
  Commander: "+20% escort attack",
  Bastion: "50% chance to save each damaged ship group",
};
const clock = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function useNow() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function Expedition({ target, onSent }: { target: string; onSent?: () => void }) {
  const { selectedPlanet, refreshUser } = useGame();
  const originId = selectedPlanet?.id;
  const [plan, set] = useState<Plan>();
  const [choice, choose] = useState("RECON");
  const [custom, edit] = useState<Fleet>();
  const [sending, send] = useState(false);
  const [notice, show] = useState("");
  const [revision, reload] = useState(0);
  const now = useNow();
  useEffect(() => {
    if (!originId) return;
    const ctrl = new AbortController();
    let timer: number;
    api
      .get("/fleet/expedition", { params: { targetId: target, originId }, signal: ctrl.signal })
      .then(({ data }: { data: Plan }) => {
        if (ctrl.signal.aborted) return;
        if (!data) {
          show("Black hole unavailable.");
          return;
        }
        set(data);
        const due = Math.min(data.changes, data.busyUntil ?? Infinity);
        timer = window.setTimeout(
          () => reload((n) => n + 1),
          Math.max(3000, due - Date.now() + 500),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) show("Couldn’t check flight conditions.");
      });
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [originId, target, revision]);
  if (!plan) return <p role="status">{notice || "Checking flight conditions…"}</p>;
  const trip = plan.choices.find((c) => c.id === choice) ?? plan.choices[0];
  const ships = custom ?? trip.ships;
  const flight = Math.max(0, ...plan.ships.filter((s) => ships[s.type]).map((s) => s.seconds));
  const seconds = flight * 2 + trip.minutes * 60;
  const size = Object.values(ships).reduce((s, n) => s + n, 0);
  const capacity = plan.pod + plan.ships.reduce((n, s) => n + s.capacity * (ships[s.type] ?? 0), 0);
  const maxLost = Math.min(size - 1, 3, Math.ceil(size / 10));
  const launch = async () => {
    if (sending || !ships.SCANNER || plan.busyUntil) return;
    send(true);
    show("");
    try {
      await api.post("/fleet/dispatch", {
        originId,
        targetId: target,
        missionType: "EXPLORE",
        ships,
        expeditionMode: trip.id,
        condition: plan.condition,
      });
      void refreshUser();
      edit(undefined);
      show("Expedition launched.");
      onSent?.();
    } catch (e: any) {
      show(e.response?.data?.error || "Couldn’t launch. Check your fleet.");
      edit(undefined);
    } finally {
      send(false);
      reload((n) => n + 1);
    }
  };
  return (
    <section className="space-y-3 text-sm">
      <div className="rounded border border-cyan-300/20 bg-cyan-400/5 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-cyan-200">{plan.condition}</strong>
          <span className="text-muted-foreground">Until {clock(plan.changes)}</span>
        </div>
        <p>{plan.hint}</p>
        <p className="text-muted-foreground">Find materials, Flux or hidden belts.</p>
      </div>
      {notice && <p role="status">{notice}</p>}
      {plan.busyUntil ? (
        <p className="text-amber-200">
          Next launch{" "}
          {plan.busyUntil > now ? "in " + duration((plan.busyUntil - now) / 1000) : "after landing"}{" "}
          ·{" "}
          <Link to="/dashboard#fleet-activity" className="underline">
            Track fleet
          </Link>
        </p>
      ) : !plan.ships.some((s) => s.type === "SCANNER") ? (
        <Link className="block text-primary" to="/shipyard">
          Build a Scanner to explore →
        </Link>
      ) : (
        <>
          {plan.choices.length > 1 && (
            <div className="flex gap-1">
              {plan.choices.map((c) => (
                <button
                  key={c.id}
                  aria-pressed={c.id === trip.id}
                  className={
                    "flex-1 rounded border p-1.5 " +
                    (c.id === trip.id
                      ? "border-primary text-primary bg-primary/10"
                      : "border-border")
                  }
                  onClick={() => {
                    choose(c.id);
                    edit(undefined);
                  }}
                >
                  {c.name}
                  <span className="block text-xs">{c.minutes} min</span>
                </button>
              ))}
            </div>
          )}
          <p className="trip-line">
            {trip.id === "RECON"
              ? "Recon is the quickest way to search for leads."
              : trip.id === "DEEP"
                ? "Longer search for larger finds with more ships at risk."
                : "A longer trip with room for more cargo."}
          </p>
          <div className="flex justify-between gap-2">
            <strong>{trip.minutes} min on site</strong>
            <span className={trip.risk === "High" ? "text-orange-300" : "text-muted-foreground"}>
              {trip.risk} risk
            </span>
          </div>
          <div className="flex items-center flex-wrap gap-2">
            {plan.ships.map((s) =>
              ships[s.type] > 0 ? (
                <div key={s.type} title={s.name} className="flex items-center gap-1">
                  <ModelImage src={shipArt(s.type)} alt="" className="size-9 rounded object-cover" />
                  <b>
                    {size === 1 && s.type === "SCANNER"
                      ? "1 Scanner"
                      : ships[s.type] + " × " + s.name}
                  </b>
                </div>
              ) : null,
            )}
            <span className="ml-auto text-xs text-muted-foreground">{fmt(capacity)} cargo</span>
          </div>
          {!ships.SCANNER ? (
            <p role="alert">Include at least one Scanner.</p>
          ) : (
            <div>
              <div className="flex justify-between gap-2">
                <span>{duration(seconds)} round trip</span>
                <strong>Back ~{clock(now + seconds * 1000)}</strong>
              </div>
              <small className="text-muted-foreground">
                {maxLost
                  ? "Up to " + maxLost + (maxLost === 1 ? " ship" : " ships") + " at risk"
                  : "Scanner returns safely"}{" "}
                · Delays possible
              </small>
            </div>
          )}
          <button
            disabled={sending || !ships.SCANNER}
            onClick={launch}
            className="flex items-center justify-center w-full gap-2 rounded bg-primary text-primary-foreground font-bold py-2.5 disabled:opacity-50"
          >
            <Compass size={17} />
            {sending
              ? "Launching…"
              : trip.id === "RECON"
                ? "Launch recon"
                : trip.id === "DEEP"
                  ? "Launch deep dive"
                  : "Launch expedition"}
          </button>
          <details>
            <summary className="flex cursor-pointer gap-1 items-center text-primary">
              Adjust fleet <ChevronDown size={16} />
            </summary>
            {plan.ships.map((s) => (
              <label key={s.type} className="flex items-center gap-2 py-2 border-b border-border">
                <span className="grow">
                  {s.name} · {s.count}
                  <small className="block text-muted-foreground">{role[s.type]}</small>
                </span>
                <input
                  aria-label={s.name}
                  type="number"
                  min={0}
                  max={s.count}
                  value={ships[s.type] || ""}
                  placeholder="0"
                  className="w-16 shrink-0 rounded bg-background border border-border p-1.5 text-base"
                  onChange={(e) =>
                    edit({
                      ...ships,
                      [s.type]: Math.max(0, Math.min(s.count, Math.floor(+e.target.value || 0))),
                    })
                  }
                />
              </label>
            ))}
            <button className="py-2 text-primary" onClick={() => edit(undefined)}>
              Use suggested fleet
            </button>
          </details>
        </>
      )}
      {bonus[plan.playerClass] && (
        <p className="text-xs text-teal-200">
          {plan.playerClass} · {bonus[plan.playerClass]}
        </p>
      )}
      <Link to="/wiki/map#black-hole-expeditions" className="block text-muted-foreground underline">
        How expeditions work
      </Link>
    </section>
  );
}

type Lead = {
  id: string;
  name: string;
  x: number;
  y: number;
  originId: string;
  origin: string;
  materials: number;
  pirate: boolean;
  expectedLosses: number;
  underway: boolean;
  depletion: number | null;
  ships: Fleet;
  seconds: number;
  expires: string;
  publicAt: string;
};
const names: Record<string, string> = {
  MINER: "Miner",
  EXCAVATOR: "Excavator",
  FIGHTER: "Fighter",
};
export function Discoveries({
  id,
  revision,
  onSent,
}: {
  id?: string;
  revision?: unknown;
  onSent?: () => void;
}) {
  const { refreshUser } = useGame();
  const [list, set] = useState<Lead[]>();
  const [sending, send] = useState("");
  const [error, warn] = useState("");
  const [version, refresh] = useState(0);
  const [all, expand] = useState(false);
  const now = useNow();
  useEffect(() => {
    const ctrl = new AbortController();
    const load = () =>
      api
        .get("/fleet/discoveries", { params: { id }, signal: ctrl.signal })
        .then(({ data }) => {
          if (!ctrl.signal.aborted) set(data);
        })
        .catch(() => {
          if (id && !ctrl.signal.aborted) warn("Couldn’t refresh discovery.");
        });
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      ctrl.abort();
      clearInterval(t);
    };
  }, [id, revision, version]);
  async function launch(l: Lead) {
    if (sending) return;
    send(l.id);
    warn("");
    try {
      await api.post("/fleet/dispatch", {
        originId: l.originId,
        targetId: l.id,
        ships: l.ships,
        missionType: l.pirate ? "ATTACK" : "MINE",
        expectedOutpost: l.pirate ? l.name : undefined,
      });
      set((prev) => prev?.map((x) => (x.id === l.id ? { ...x, underway: true } : x)));
      void refreshUser();
      onSent?.();
    } catch (e: any) {
      warn(e.response?.data?.error || "Unable to send fleet.");
    } finally {
      send("");
      refresh((v) => v + 1);
    }
  }
  // A dispatched fleet already has a dashboard row. Keep its confirmation
  // in the original message and resurface the discovery when idle again.
  const active = list?.filter((l) => Date.parse(l.expires) > now && (id || !l.underway));
  if (!active?.length)
    return id ? (
      <p className="text-sm text-muted-foreground">
        {error || (list ? "Discovery no longer available." : "Checking discovery…")}
      </p>
    ) : null;
  return (
    <section className={id ? "rounded border border-teal-500/30 bg-teal-400/5" : "module"}>
      {!id && (
        <h2>
          Discoveries <span>{active.length}</span>
        </h2>
      )}
      {active.slice(0, all ? undefined : 2).map((l) => {
        const exclusive = Date.parse(l.publicAt) > now;
        const until = Date.parse(exclusive ? l.publicAt : l.expires);
        const late = miningDeadline(l.expires, l.depletion, now + l.seconds * 1000);
        const icon = l.pirate ? <Swords size={16} /> : <Pickaxe size={16} />;
        const label = Object.entries(l.ships)
          .map(([k, n]) => n + " " + names[k] + (n === 1 ? "" : "s"))
          .join(" + ");
        return (
          <div
            key={l.id}
            className="flex items-center flex-wrap gap-2 justify-between px-4 py-3 text-sm border-b border-border last:border-0"
          >
            <div>
              <Link
                className="flex gap-2 font-semibold items-center text-primary"
                to={`/map?x=${l.x}&y=${l.y}&intel=${l.id}`}
              >
                {icon}
                {l.name} [{l.x}, {l.y}]
              </Link>
              <div className="text-muted-foreground">
                {fmt(l.materials)} materials ·{" "}
                <span className={exclusive ? "text-teal-300" : ""}>
                  {exclusive ? "Private" : "Expires"} · {duration((until - now) / 1000)}
                </span>
              </div>
            </div>
            {l.underway ? (
              <strong className="text-teal-300">Fleet dispatched</strong>
            ) : !label || late ? (
              <span className="text-muted-foreground">
                {late ? (l.pirate ? "Too far away" : late) : l.pirate ? "More Fighters needed" : "No idle miners"}
              </span>
            ) : (
              <div className="space-y-1">
                <button
                  disabled={!!sending}
                  onClick={() => launch(l)}
                  className="rounded border border-primary/60 px-3 py-1.5 font-semibold text-primary disabled:opacity-50"
                >
                  {sending === l.id ? "Sending…" : "Send " + label}
                </button>
                <small className="block text-muted-foreground">
                  From {l.origin} · {duration(l.seconds)} away
                  {l.expectedLosses > 0 && (
                    <span className="block text-orange-300">
                      Estimated losses · {l.expectedLosses}{" "}
                      {l.expectedLosses === 1 ? "Fighter" : "Fighters"}
                    </span>
                  )}
                </small>
              </div>
            )}
          </div>
        );
      })}
      {error && (
        <p className="p-3 text-amber-200" role="alert">
          {error}
        </p>
      )}
      {active.length > 2 && (
        <button className="p-3 text-primary" onClick={() => expand(!all)}>
          {all ? "Show less" : "Show all discoveries"}
        </button>
      )}
    </section>
  );
}
