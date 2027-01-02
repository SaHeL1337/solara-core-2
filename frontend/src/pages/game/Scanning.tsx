import { ModelImage } from "@/components/game/ModelImage";
import { shipArt } from "@/lib/shipArt";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Place } from "./messages/Links";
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
  probeAt?: string | null;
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
  shipsAway?: {
    target?: Location;
    targetName: string;
    missionType: string;
    returnAt?: string;
    ships: Units;
  }[];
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
        : (m < 60 ? m + "m" : m < 1440 ? Math.floor(m / 60) + "h" : Math.floor(m / 1440) + "d") +
          " ago"}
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
          <Age now={now} date={r.probeAt ?? r.createdAt} />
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
          {!archive && r.resources && r.probeAt === undefined && "Earlier observations retained."}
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
                    {human(f.missionType)} → {f.target ? <Place point={f.target} /> : f.targetName}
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
type Forecast = {
  risk: string;
  expected: string | null;
  seconds: number;
  speed: number;
  min: number | null;
  max: number | null;
};
// Match the public forecast bands in modules/scans/rules.ts. Never infer
// the target's current inventory. The server previews the actual order.
const resistanceEstimate: Record<string, number> = {
  Minimal: 5,
  Low: 11,
  Moderate: 18,
  High: 30,
  Extreme: 55,
};
export function scanPlan(available: number, report?: Intel) {
  const strength = report?.resistance ? resistanceEstimate[report.resistance] : undefined;
  const standard = Math.ceil((strength ?? 10) / 2);
  const deep = Math.ceil((strength ?? 5) / 3);
  const mode: Mode = available >= standard || (!strength && available >= 3) ? "STANDARD" : "DEEP";
  const count = Math.min(available, mode === "STANDARD" ? standard : deep);
  const reason = !strength
    ? "Check resistance first. Light defenses may also reveal the garrison."
    : available < deep
      ? "Too few for a reliable garrison report. Aim for " +
        deep +
        " Deep probes or " +
        standard +
        " Standard."
      : mode === "DEEP"
        ? "A longer scan can reveal the garrison with fewer probes."
        : "Aims to reveal stationed ships without the extra exposure of a Deep scan.";
  const power = count * (mode === "STANDARD" ? 2 : 3);
  const warning = strength && power < strength / 4
    ? "Interception likely. You could lose every probe."
    : strength && power < strength
      ? "Too few probes to reliably reveal the garrison."
      : !strength && available < 3
        ? "Resistance unknown. You could lose every probe."
        : undefined;
  return { mode, count, reason, warning };
}
const modeHelp: Record<Mode, string> = {
  QUICK: "Fastest and least likely to be detected. Best for a light check with plenty of probes.",
  STANDARD: "Balanced for checking resources and defenders before a raid.",
  DEEP: "Strongest per probe. Better against resistance, but easier to detect.",
};
function preferences() {
  try {
    return JSON.parse(localStorage.getItem("scan-orders") ?? "null");
  } catch {
    return null;
  }
}
export async function sendScan(
  origin: Location,
  target: Location,
  { count, mode }: { count: number; mode: Mode },
) {
  const { data } = await api.post("/fleet/dispatch", {
    originId: origin.id,
    targetId: target.id,
    missionType: "SCAN",
    ships: { SCANNER: count },
    scanMode: mode,
  });
  toast.success("Probes sent to " + target.name);
  return data.data as Movement;
}

export function ScanDialog({
  origin,
  target,
  available,
  ready,
  report,
  onClose,
  onSent,
}: {
  origin: Location;
  target: Location;
  available: number;
  ready: boolean;
  report?: Intel;
  onClose: () => void;
  onSent: (movement: Movement) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [settings] = useState(preferences);
  const recommended = scanPlan(available, report);
  const [mode, select] = useState<Mode>(recommended.mode);
  const [raw, set] = useState(String(recommended.count));
  const [busy, send] = useState(false);
  const [error, warn] = useState("");
  const [estimate, show] = useState<Forecast>();
  const [durations, setDurations] =
    useState<Record<Mode, { seconds: number; multiplier: number }>>();
  const count = Number(raw);
  const usingPlan = mode === recommended.mode && count === recommended.count;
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
    if (!valid || busy || !ready) return;
    send(true);
    try {
      const movement = await sendScan(origin, target, { count, mode });
      try {
        localStorage.setItem("scan-orders", JSON.stringify({ count, mode }));
      } catch {
        /* Preferences are optional. */
      }
      onSent(movement);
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
      onCancel={(event) => busy ? event.preventDefault() : onClose()}
      aria-labelledby="probe-title"
      onClick={(e) => {
        if (!busy && e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void dispatch();
        }}
      >
        <header>
          <ModelImage src={shipArt("SCANNER")} alt="" />
          <div>
            <h2 id="probe-title">Scan {target.name}</h2>
            <small>
              From {origin.name} · [{target.x}, {target.y}]
            </small>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close scan">
            <X size={20} />
          </button>
        </header>
        <div className="probe-plan">
          <strong>
            Recommended · {recommended.count} {human(recommended.mode)}{" "}
            {recommended.count === 1 ? "probe" : "probes"}
          </strong>
          <p>{recommended.reason}</p>
          {!usingPlan && (
            <button
              type="button"
              onClick={() => {
                change(recommended.count);
                select(recommended.mode);
              }}
            >
              Use recommendation
            </button>
          )}
        </div>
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
        <details className="map-options">
          <summary>Adjust scan mode · {human(mode)}</summary>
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
                <small>
                  {durations ? durations[m].seconds + "s · ×" + durations[m].multiplier : "…"}
                </small>
              </button>
            ))}
          </div>
          <p>{modeHelp[mode]}</p>
          {modes.includes(settings?.mode) && settings.count > 0 && settings.count <= available && (
            <button
              type="button"
              onClick={() => {
                change(settings.count);
                select(settings.mode);
              }}
            >
              Last order · {settings.count} {human(settings.mode)}
            </button>
          )}
        </details>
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
            Expected intel
            <strong>
              {estimate?.expected === "Military"
                ? "Resources, buildings & garrison"
                : estimate?.expected === "Deep intelligence"
                  ? "Garrison & away fleets"
                  : (estimate?.expected ??
                    (report?.resistance ? "…" : "Resistance check"))}
            </strong>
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
              ? "Based on " + calendar(report.probeAt ?? report.createdAt) + ". Defenses may have changed."
              : "The first scan reveals resistance. You may lose every probe."}
          </small>
        </div>
        <div className="scan-line">
          <span>
            Report in
            {estimate && (
              <small className="block">
                {duration(travel)} flight + {duration(estimate.seconds)} scan
              </small>
            )}
          </span>
          <strong>{estimate ? formatTime(travel + estimate.seconds) : "…"}</strong>
        </div>
        {estimate?.expected === "Intercepted" && (
          <p className="decision-note">
            Interception likely. Build more probes or increase scan strength before sending.
          </p>
        )}
        {!valid && <p>Choose 1 to {available} probes.</p>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={!valid || busy || !ready}>
          <Radio size={18} />
          {busy ? "Sending…" : "Dispatch probes"}
        </button>
      </form>
    </dialog>
  );
}
