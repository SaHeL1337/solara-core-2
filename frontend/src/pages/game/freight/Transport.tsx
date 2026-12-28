import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRightLeft,
  ChevronRight,
  Clock3,
  PackageOpen,
  Truck,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { formatNumber as fmt, formatTime } from "@/lib/utils";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import { planetImage, type PlanetType } from "@/lib/planets";
import { ore } from "../empire/shared";
import { FreightPolicy, loadLabel, roles, type Cargo } from "./Policy";

type Port = {
  id: string;
  name: string;
  planetType: PlanetType;
  level: number;
  limit: number;
  free: number;
  stock: Cargo;
  inbound: Cargo;
  storage: number;
  production: Cargo;
  next?: { name: string; cost: Cargo };
  firstReturn: string | null;
  siege: boolean;
  role: string;
  group: string | null;
  status: string | null;
};
type Trip = {
  id: string;
  origin: string;
  destination: string;
  phase: string;
  reason: string | null;
  automatic: boolean;
  cargo: Cargo;
  delivered: Cargo | null;
  returned: Cargo | null;
  dueAt: string;
  returnsAt: string;
  launchedAt: string;
};
type Quote = {
  origin: Port;
  destination?: Port;
  seconds: number;
  now: string;
  active: Trip[];
  recent: Trip[];
  freightPaused: boolean;
  freightCheck: string | null;
};
const empty = { titanium: 0, silicate: 0, isotope: 0 };
const total = (c: Cargo) => c.titanium + c.silicate + c.isotope;
const icons = [TitaniumIcon, SilicateIcon, IsotopeIcon];
const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const countdown = (at: string, now: number) =>
  formatTime(Math.max(0, Math.ceil((Date.parse(at) - now) / 1000)));

function Receipt({
  trip: t,
  now,
  recall,
}: {
  trip: Trip;
  now: number;
  recall?: (id: string) => void;
}) {
  const flying = t.phase === "OUTBOUND";
  const back = t.phase === "RETURNING";
  const lost = total(t.cargo) - total(t.delivered ?? empty) - total(t.returned ?? empty);
  return (
    <article className="fr-receipt">
      <div className="fr-line">
        <strong>
          {t.origin} → {t.destination}
        </strong>
        <span>
          {t.dueAt ? (
            <>
              {flying ? "Arrives" : "Hub free"} · {countdown(t.dueAt, now)}
            </>
          ) : t.phase === "LOST" ? (
            "Lost"
          ) : (
            time(Date.parse(t.returnsAt))
          )}
        </span>
      </div>
      <small>
        {t.automatic ? "Auto · " : ""}
        {loadLabel(t.cargo)}
      </small>
      {t.delivered && <small>Delivered · {loadLabel(t.delivered)}</small>}
      {t.reason && (
        <small className="fr-warn">
          {t.reason}
          {back && lost > 0 ? " · " + fmt(lost) + " returning" : ""}
        </small>
      )}
      {t.returned && !!total(t.returned) && <small>Returned · {loadLabel(t.returned)}</small>}
      {!t.dueAt && lost > 0 && <small>Lost · {fmt(lost)}</small>}
      {flying && (
        <div className="fr-line">
          <small>Hub free at {time(Date.parse(t.returnsAt))}</small>
          <button
            className="control"
            disabled={!recall || Date.parse(t.dueAt) <= now}
            onClick={() => recall?.(t.id)}
          >
            Recall
          </button>
        </div>
      )}
    </article>
  );
}

export function Transport() {
  const { user, selectedPlanet } = useGame();
  const [params, setParams] = useSearchParams();
  if (!user || !selectedPlanet) return null;
  const planets = user.planets;
  const requested = params.get("to");
  const from =
    planets.find((p) => p.id === params.get("from"))?.id ??
    (requested === selectedPlanet.id
      ? planets.find((p) => p.id !== requested)?.id
      : selectedPlanet.id) ??
    selectedPlanet.id;
  const to =
    planets.find((p) => p.id === requested && p.id !== from)?.id ??
    planets.find((p) => p.id !== from)?.id ??
    "";
  return (
    <RouteForm
      key={from + "/" + to}
      from={from}
      to={to}
      change={(a, b) => setParams({ tab: "transport", from: a, to: b }, { replace: true })}
    />
  );
}

function RouteForm({
  from,
  to,
  change,
}: {
  from: string;
  to: string;
  change: (a: string, b: string) => void;
}) {
  const { user, refreshUser } = useGame();
  const [data, setData] = useState<Quote>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [settings, setSettings] = useState<string[]>();
  const [cargo, setCargo] = useState<Cargo>(empty);
  const [now, setNow] = useState(Date.now);
  const id = useRef("");
  const offset = useRef(0);
  const current = useRef<AbortController>();
  const load = useCallback(async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    try {
      const r = await api.get<Quote>("/trading/freight", {
        params: { from, to },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      offset.current = Date.parse(r.data.now) - Date.now();
      setData(r.data);
      setNow(Date.now() + offset.current);
      setFailed(false);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    }
  }, [from, to]);
  useEffect(() => {
    void load();
    const tick = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => {
      clearInterval(tick);
      current.current?.abort();
    };
  }, [load]);
  useEffect(() => {
    if (!data || busy) return;
    const timer = setTimeout(
      () => {
        void load();
      },
      data.active.length ? 5000 : 12000,
    );
    return () => clearTimeout(timer);
  }, [data, load, busy, failed]);
  function edit(amount: Cargo) {
    id.current = "";
    setCargo(amount);
  }
  async function action(path: string, body: object, success: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api.post("/trading/freight/" + path, body);
      toast.success(success);
      if (path === "send") edit(empty);
      await refreshUser();
    } catch {
      /* API interceptor displays the error and the form stays editable. */
    } finally {
      await load();
      setBusy(false);
    }
  }
  if (!user) return null;
  if (!data)
    return failed ? (
      <button className="control" onClick={load}>
        Retry loading transport
      </button>
    ) : (
      <p>Loading Trading Hubs…</p>
    );
  const { origin: a, destination: b, seconds } = data;
  const unlocked = user.researchedNodes.some((t) => t.nodeId === "AUTO_FREIGHT");
  const used = total(cargo);
  const room = (k: keyof Cargo) => (b ? Math.max(0, b.storage - b.stock[k] - b.inbound[k]) : 0);
  const space = (k: keyof Cargo) =>
    Math.max(0, room(k) - Math.floor(((b?.production[k] ?? 0) * seconds) / 3600));
  const max = (k: keyof Cargo) =>
    Math.max(0, Math.min(a.stock[k], space(k), a.free - used + cargo[k]));
  const blocked = !b
    ? "A second planet is needed"
    : !a.level
      ? "Build a Trading Hub at the origin"
      : a.siege
        ? "Exports paused during siege"
        : !a.free
          ? "All cargo space in use"
          : ore.every((k) => room(k) === 0)
            ? "Destination storage is full"
            : used > a.free
              ? "Cargo exceeds free space"
              : ore.some((k) => cargo[k] > a.stock[k])
                ? "Insufficient stock at origin"
                : ore.some((k) => cargo[k] > room(k))
                  ? "Exceeds destination storage"
                  : "";
  const overflow = ore.reduce((n, k) => n + Math.max(0, cargo[k] - space(k)), 0);
  function fill(upgrade: boolean) {
    const next = upgrade ? { ...empty } : { ...cargo };
    let left = a.free - total(next);
    for (const k of ore) {
      const target =
        upgrade && b?.next ? Math.max(0, b.next.cost[k] - b.stock[k] - b.inbound[k]) : Infinity;
      const n = Math.max(0, Math.min(a.stock[k] - next[k], space(k) - next[k], left, target));
      next[k] += n;
      left -= n;
    }
    if (!total(next))
      toast.info(
        upgrade
          ? "No missing materials can be sent right now."
          : "No room after production and incoming shipments.",
      );
    edit(next);
  }
  function endpoint(port: Port | undefined, label: string) {
    return (
      <label className="fr-port">
        <img src={planetImage(port?.planetType)} alt="" />
        <span>{label}</span>
        <select
          aria-label={label}
          value={port?.id ?? ""}
          disabled={busy || !port}
          onChange={(e) => {
            const v = e.target.value;
            if (port === a) change(v, v === to ? from : to);
            else change(from, v);
          }}
        >
          {!port && <option value="">No other planet</option>}
          {user?.planets
            .filter((p) => port === a || p.id !== from)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} [{p.x}, {p.y}]
              </option>
            ))}
        </select>
      </label>
    );
  }
  return (
    <div className="fr-grid">
      <div className="fr-stack">
        <section className="well fr-manifest">
          <div className="fr-route">
            {endpoint(a, "From")}
            <button
              className="control"
              aria-label="Swap planets"
              disabled={!b || busy}
              onClick={() => change(to, from)}
            >
              <ArrowRightLeft />
            </button>
            {endpoint(b, "To")}
          </div>
          {failed && (
            <button className="control" onClick={load}>
              Refresh stock before sending
            </button>
          )}
          <div className="fr-line">
            <strong>Hub level {a.level}</strong>
            <span>
              {fmt(a.free)} / {fmt(a.limit)} cargo free
            </span>
          </div>
          <progress
            max={a.limit || 1}
            value={Math.max(0, a.free - used)}
            aria-label="Cargo remaining after dispatch"
          />
          {a.firstReturn && <small>Next capacity returns in {countdown(a.firstReturn, now)}</small>}
          {b && (
            <>
              <div className="fr-caption">
                <span>{a.name} · Stock</span>
                <span>{b.name} · Storage</span>
              </div>
              <div className="fr-materials">
                {ore.map((k, i) => {
                  const Icon = icons[i];
                  return (
                    <div key={k} className="fr-material">
                      <div>
                        <strong className={k}>
                          <Icon />
                          {k}
                        </strong>
                        <small>{fmt(a.stock[k])} available</small>
                      </div>
                      <div className="fr-amount">
                        <input
                          aria-label={k + " to send"}
                          inputMode="numeric"
                          placeholder="0"
                          disabled={busy}
                          maxLength={9}
                          value={cargo[k] || ""}
                          onChange={(e) => {
                            if (/^\d*$/.test(e.target.value))
                              edit({ ...cargo, [k]: Number(e.target.value) });
                          }}
                        />
                        <button
                          aria-label={"Max " + k}
                          disabled={busy || !max(k)}
                          onClick={() => edit({ ...cargo, [k]: max(k) })}
                        >
                          Max
                        </button>
                      </div>
                      <div className="fr-dest">
                        {fmt(b.stock[k])} stored
                        <small>
                          {b.inbound[k] > 0 && fmt(b.inbound[k]) + " inbound · "}
                          {fmt(space(k))} room on arrival
                        </small>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="fr-line fr-fill">
                <button
                  className="control"
                  disabled={busy || !!blocked}
                  onClick={() => fill(false)}
                >
                  Fill remaining space
                </button>
                {b.next && (
                  <button className="control" disabled={busy || !a.free} onClick={() => fill(true)}>
                    Fund {b.next.name}
                  </button>
                )}
                {used > 0 && (
                  <button className="text-primary" disabled={busy} onClick={() => edit(empty)}>
                    Clear
                  </button>
                )}
              </div>
              <small>
                Room includes expected production and inbound cargo.
                {!b.next &&
                  " Assign a construction template at the destination to fund its next upgrade."}
              </small>
              <div className="fr-line fr-times">
                <span>
                  <Clock3 /> Arrives in {formatTime(seconds)}
                </span>
                <span>Hub free again in {formatTime(2 * seconds)}</span>
              </div>
              {overflow > 0 && (
                <p className="fr-warn">
                  About {fmt(overflow)} may return. Excess that cannot fit at home is lost.
                </p>
              )}
            </>
          )}
          {blocked && (
            <div className="fr-line">
              <span className="fr-warn">{blocked}</span>
              {!a.level && (
                <Link className="text-primary" to="/planets">
                  Open Empire
                </Link>
              )}
            </div>
          )}
          <button
            className="control primary"
            disabled={!used || busy || !!blocked || failed}
            onClick={() => {
              if (!id.current) id.current = crypto.randomUUID();
              void action(
                "send",
                { from, to, cargo, requestId: id.current },
                "Shipment dispatched to " + b?.name,
              );
            }}
          >
            <Truck /> {used ? "Send " + fmt(used) + " to " + b?.name : "Send resources"}
          </button>
        </section>
        {!!data.recent.length && (
          <details className="well fr-history">
            <summary>Recent shipments · {a.name}</summary>
            {data.recent.map((t) => (
              <Receipt key={t.id} trip={t} now={now} />
            ))}
          </details>
        )}
      </div>
      <div className="fr-stack">
        <section className="well fr-auto">
          <h2>
            <SlidersHorizontal /> Automatic balancing
          </h2>
          {unlocked ? (
            <>
              <div className="fr-line">
                <strong>{a.name}</strong>
                <span>{roles[a.role]}</span>
              </div>
              {a.role !== "off" && (
                <small>
                  {a.group
                    ? (user.tags.find((t) => t.id === a.group)?.name ?? "Missing group")
                    : "Empire pool"}{" "}
                  · {a.status}
                </small>
              )}
              {data.freightPaused ? (
                <span className="fr-warn">Paused across your empire</span>
              ) : (
                data.freightCheck && (
                  <small>Next empire check in {countdown(data.freightCheck, now)}</small>
                )
              )}
              <div className="fr-line">
                <button className="control" onClick={() => setSettings([from])}>
                  Configure
                </button>
                {(data.freightPaused || data.freightCheck) && (
                  <button
                    disabled={busy}
                    className="control"
                    onClick={() =>
                      action(
                        "pause",
                        { paused: !data.freightPaused },
                        data.freightPaused ? "Freight resumed" : "Automatic freight paused",
                      )
                    }
                  >
                    {data.freightPaused ? "Resume all" : "Pause all"}
                  </button>
                )}
              </div>
              <Link to="/planets?tab=trading">
                Manage planets in Empire <ChevronRight />
              </Link>
            </>
          ) : (
            <>
              <small>
                Research Automated Freight to supply other planets with surplus stock while offline.
              </small>
              <Link to="/techtree" state={{ reviewNodeId: "AUTO_FREIGHT" }}>
                View research <ChevronRight />
              </Link>
            </>
          )}
        </section>
        <section className="well fr-active">
          <h2>
            <PackageOpen /> Shipments · {a.name}
          </h2>
          {data.active.length ? (
            data.active.map((t) => (
              <Receipt
                key={t.id}
                trip={t}
                now={now}
                recall={
                  busy
                    ? undefined
                    : (tripId) => action("recall", { id: tripId }, "Convoy returning home")
                }
              />
            ))
          ) : (
            <small>No cargo in transit</small>
          )}
        </section>
      </div>
      {settings && (
        <FreightPolicy
          ids={settings}
          initial={a}
          close={() => setSettings(undefined)}
          refresh={() => void load()}
        />
      )}
    </div>
  );
}
