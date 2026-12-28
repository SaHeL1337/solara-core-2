import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { X, Minus, Plus, Radio } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { duration, formatNumber, formatTime } from "@/lib/utils";
import type { Movement } from "./FlightPaths";
import "./scanning.css";

type Location = { id: string; name: string; x: number; y: number };
type Mode = "QUICK" | "STANDARD" | "DEEP";
const modes: Mode[] = ["QUICK", "STANDARD", "DEEP"];
type Units = { type: string; count: number }[];
export type Intel = {
  createdAt: string;
  times?: Record<string, string>;
  resistance?: string;
  failed?: boolean;
  count?: number;
  mode?: Mode;
  label?: string;
  losses?: number;
  retry?: number;
  identified?: boolean;
  detected?: boolean;
  resources?: Record<string, number>;
  buildings?: { type: string; level: number }[];
  shipsOnPlanet?: Units;
  shipsAway?: { targetName: string; missionType: string; returnAt?: string; ships: Units }[];
};
const human = (s: string) =>
  s
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
const units = (list: Units) =>
  list.map((s) => formatNumber(s.count) + " " + human(s.type)).join(" · ") || "None";
const calendar = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function useClock(interval: number) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
export function ScanCountdown({ fleet }: { fleet: Movement }) {
  const left = Math.max(0, Math.ceil((Date.parse(fleet.arrivalTime) - useClock(1000)) / 1000));
  return (
    <span>
      {left > (fleet.scanSeconds ?? 0) ? "Inbound" : "Scanning"} ·{" "}
      {left ? formatTime(left) : "Resolving…"}
    </span>
  );
}
function Age({ date, now }: { date: string; now: number }) {
  const m = Math.max(0, Math.floor((now - Date.parse(date)) / 60000));
  return (
    <time
      dateTime={date}
      title={new Date(date).toLocaleString()}
      data-age={m < 10 ? "fresh" : m < 60 ? "recent" : "old"}
    >
      {m === 0
        ? "Just now"
        : (m < 60 ? m + "m" : m < 1440 ? Math.floor(m / 60) + "h" : Math.floor(m / 1440) + "d") + " ago"}
    </time>
  );
}
export function Intelligence({ report: r, archive = false }: { report: Intel; archive?: boolean }) {
  const now = useClock(30000);
  function block(key: string, title: string, body: ReactNode) {
    const date = r.times?.[key] ?? r.createdAt;
    return (
      <details
        open={key === "resources" || key === "shipsOnPlanet"}
        className="scan-block"
        data-stale={now - Date.parse(date) >= 3600000}
      >
        <summary>
          {title}
          <Age now={now} date={date} />
        </summary>
        <div>{body}</div>
      </details>
    );
  }
  return (
    <div className="scan-intel">
      {r.resistance && (
        <div className="scan-line">
          <strong>{r.resistance} resistance</strong>
          <Age now={now} date={r.createdAt} />
        </div>
      )}
      {r.label && (
        <p>
          {human(r.mode!)} · {r.label} · {r.losses} of {r.count} lost
          {r.identified ? " · Identified" : r.detected ? " · Detected" : " · Unseen"}
        </p>
      )}
      {r.failed && (
        <p>
          {r.retry
            ? "Try " + r.retry + " probes" + (r.mode !== "DEEP" ? " or a longer scan" : "") + "."
            : "Scan intercepted."}{" "}
          {!archive && r.resources && "Earlier observations retained."}
        </p>
      )}
      {r.resources &&
        block(
          "resources",
          "Resources",
          Object.entries(r.resources).map(([k, v]) => (
            <div key={k} className="scan-line">
              {human(k)}
              <b>{formatNumber(Math.floor(v))}</b>
            </div>
          )),
        )}
      {r.buildings &&
        block(
          "buildings",
          "Buildings",
          r.buildings.length
            ? r.buildings.map((b) => (
                <div key={b.type} className="scan-line">
                  {human(b.type)}
                  <b>Lv. {b.level}</b>
                </div>
              ))
            : "None",
        )}
      {r.shipsOnPlanet && block("shipsOnPlanet", "Garrison", units(r.shipsOnPlanet))}
      {r.shipsAway &&
        block(
          "shipsAway",
          "Fleets away",
          r.shipsAway.length
            ? r.shipsAway.map((f, i) => (
                <div key={i}>
                  <strong>
                    {human(f.missionType)} → {f.targetName}
                  </strong>
                  <p>{units(f.ships)}</p>
                  <p>{f.returnAt ? "Est. return " + calendar(f.returnAt) : "Return unknown"}</p>
                </div>
              ))
            : "None",
        )}
    </div>
  );
}
type ScanMessageData = {
  type: string;
  target: Location;
  origin?: Location;
  commander?: string;
  report?: Intel;
  losses: number;
  count: number;
};
export function ScanMessage({ data: d }: { data: ScanMessageData }) {
  const map = (point: Location) => "/map?x=" + point.x + "&y=" + point.y + "&intel=" + point.id;
  return (
    <div className="scan-intel">
      <strong>
        {d.target.name} [{d.target.x}, {d.target.y}]
      </strong>
      {d.report ? (
        <Intelligence report={d.report} archive />
      ) : (
        <p>
          {d.commander ?? "An unidentified commander"} sent {d.count} probes. Your defenses destroyed{" "}
          {d.losses}.
          {d.origin && " Origin · " + d.origin.name + " [" + d.origin.x + ", " + d.origin.y + "]"}
        </p>
      )}
      <Link to={map(d.target)}>{d.report ? "View intelligence on map" : "View planet"}</Link>
      {d.origin && <Link to={map(d.origin)}>View origin and scan back</Link>}
    </div>
  );
}
type Forecast = {
  risk: string;
  expected: string | null;
  seconds: number;
  speed: number;
  min: number | null;
  max: number | null;
};
function preferences() {
  try {
    return JSON.parse(localStorage.getItem("scan-orders") ?? "null");
  } catch {
    return null;
  }
}
export function ScanDialog({
  origin,
  target,
  available,
  report,
  onClose,
  onSent,
}: {
  origin: Location;
  target: Location;
  available: number;
  report?: Intel;
  onClose: () => void;
  onSent: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings] = useState(preferences);
  const [mode, select] = useState<Mode>(modes.includes(settings?.mode) ? settings.mode : "STANDARD");
  const [raw, set] = useState(String(Math.min(available, Number(settings?.count) || 5)));
  const [busy, send] = useState(false);
  const [error, warn] = useState("");
  const [estimate, show] = useState<Forecast>();
  const [durations, setDurations] = useState<Record<Mode, { seconds: number; multiplier: number }>>();
  const count = Number(raw);
  const valid = Number.isSafeInteger(count) && count >= 1 && count <= available;
  const change = (n: number) => set(String(Math.min(available, Math.max(1, n))));
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    show(undefined);
    warn("");
    if (!valid) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(
          "/map/objects/" + target.id + "/report?mode=" + mode + "&count=" + count,
          { signal: abort.signal },
        );
        if (!abort.signal.aborted) {
          show(data.forecast);
          setDurations(data.modes);
        }
      } catch {
        if (!abort.signal.aborted) warn("Preview unavailable. You can still dispatch.");
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [mode, count, valid, target.id]);
  async function dispatch() {
    if (!valid || busy) return;
    send(true);
    try {
      await api.post("/fleet/dispatch", {
        originId: origin.id,
        targetId: target.id,
        missionType: "SCAN",
        ships: { SCANNER: count },
        scanMode: mode,
      });
      try {
        localStorage.setItem("scan-orders", JSON.stringify({ count, mode }));
      } catch {
        /* Preferences are optional. */
      }
      toast.success("Probes sent to " + target.name);
      onSent();
    } catch (e: any) {
      warn(e.response?.data?.error ?? "Dispatch failed");
      send(false);
    }
  }
  const travel = estimate
    ? Math.ceil(Math.hypot(origin.x - target.x, origin.y - target.y) / estimate.speed)
    : 0;
  return (
    <dialog
      className="probe-dialog"
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="probe-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void dispatch();
        }}
      >
        <header>
          <img src="/ships/scanner.webp" alt="" />
          <div>
            <h2 id="probe-title">Scan {target.name}</h2>
            <small>
              From {origin.name} · [{target.x}, {target.y}]
            </small>
          </div>
          <button type="button" onClick={onClose} aria-label="Close scan">
            <X size={20} />
          </button>
        </header>
        <label className="scan-line" htmlFor="probe-count">
          Scanner probes <small>{formatNumber(available)} available</small>
        </label>
        <div className="probe-step">
          <button type="button" aria-label="Fewer probes" onClick={() => change(count - 1)}>
            <Minus size={16} />
          </button>
          <input
            id="probe-count"
            type="number"
            inputMode="numeric"
            min={1}
            max={available}
            value={raw}
            onChange={(e) => set(e.target.value)}
          />
          <button type="button" aria-label="More probes" onClick={() => change(count + 1)}>
            <Plus size={16} />
          </button>
        </div>
        <div className="probe-choices">
          {[5, 10, 25, 50].map((n) => (
            <button type="button" key={n} disabled={n > available} onClick={() => change(n)}>
              {n}
            </button>
          ))}
          <button type="button" onClick={() => change(available)}>
            Max
          </button>
        </div>
        {report?.retry && report.retry <= available && (
          <button
            className="probe-retry"
            type="button"
            onClick={() => {
              change(report.retry!);
              select(report.mode!);
            }}
          >
            Try {report.retry} probes · {human(report.mode!)}
          </button>
        )}
        <div className="probe-choices">
          {modes.map((m) => (
            <button type="button" key={m} aria-pressed={mode === m} onClick={() => select(m)}>
              {human(m)}
              <small>{durations ? durations[m].seconds + "s · ×" + durations[m].multiplier : "…"}</small>
            </button>
          ))}
        </div>
        <div className="probe-info">
          {valid && (
            <div className="scan-line">
              Probes left at home<strong>{formatNumber(available - count)}</strong>
            </div>
          )}
          <div className="scan-line">
            Last resistance<strong>{report?.resistance ?? "Unknown"}</strong>
          </div>
          <div className="scan-line">
            Expected intel<strong>{estimate?.expected ?? (report?.resistance ? "…" : "Unknown")}</strong>
          </div>
          <div className="scan-line">
            Detection risk
            <strong>
              {estimate?.risk ?? "…"}
              {!report?.resistance && estimate ? " or higher" : ""}
            </strong>
          </div>
          <div className="scan-line">
            Estimated losses
            <strong>
              {estimate?.min == null
                ? "Unknown"
                : estimate.min === estimate.max
                  ? estimate.min
                  : estimate.min + "–" + estimate.max}
            </strong>
          </div>
          <small>
            {report?.resistance
              ? "Based on " + calendar(report.createdAt) + ". Defenses may have changed."
              : "The first scan reveals resistance. You may lose every probe."}
          </small>
        </div>
        <div className="scan-line">
          <span>
            Report in
            {estimate && <small className="block">{duration(travel)} flight + {duration(estimate.seconds)} scan</small>}
          </span>
          <strong>{estimate ? formatTime(travel + estimate.seconds) : "…"}</strong>
        </div>
        {!valid && <p>Choose 1 to {available} probes.</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={!valid || busy}>
          <Radio size={18} />
          {busy ? "Sending…" : "Dispatch probes"}
        </button>
      </form>
    </dialog>
  );
}
