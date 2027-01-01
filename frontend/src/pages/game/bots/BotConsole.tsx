import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, RefreshCw, SlidersHorizontal, Undo2 } from "lucide-react";
import { isAxiosError } from "axios";
import api from "@/lib/api";
import "./bots.css";

type Settings = {
  pause?: boolean;
  range?: number;
  reserve?: number;
  pace?: number;
  weights?: Record<string, number>;
  disabled?: string[];
  focus?: string;
  expires?: number;
};
type Pilot = {
  id: string;
  name: string;
  routine: string;
  style: string;
  skill: string;
  role: string;
  home?: { x: number; y: number };
  worlds: number;
  minutes: number;
  visits: number;
  due: string | null;
  until: string | null;
  goal?: string;
  last?: { at: string; message: string; kind: string };
  blocked: number;
  policy: Settings;
  version: string;
};
type Option = { reason: string; score: number };
type Entry = {
  id: string;
  pilot: string;
  at: string;
  message: string;
  kind: string;
  subject?: string;
  receipt?: string;
  outcome?: string;
  considered?: string[];
  details: {
    policy?: Settings;
    version?: string;
    seed?: string;
    controllerVersion?: number;
    notes?: string[];
    alternatives?: Option[];
    picked?: { reason: string };
    evidence?: {
      strategy?: {
        skill: string;
        strategy: string;
        reserve: number;
        trips: number;
        utilization: number;
        yieldPct: number;
        unmet: number;
        profit: number;
        raids: number;
        losses: number;
        change?: number;
        fighters: number;
        guards: number;
        bulwarks?: number;
        enemy?: { name: string; runs: number; weapons: string; damage: number; at: number };
        miningGrowth: number;
      };
      x: number;
      y: number;
      name: string;
      titanium: number;
      silicate: number;
      isotope: number;
      flux: number;
      ships: Record<string, number>;
      fields: { id: string; x: number; y: number; available: number; miners: number }[];
    };
  };
};
type Report = {
  conflict?: {
    protected: number;
    active: number;
    nextExpiry: string | null;
    launches: {
      bot: boolean;
      rival: boolean;
      targets: number;
      scans: number;
      raids: number;
      conquests: number;
      reinforcements: number;
      peak: number;
    }[];
  };
  scarcity?: { worlds: number; dry: number; mean: number };
  mining?: {
    bot: boolean;
    trips: number;
    contested: number;
    debris: number;
    empty: number;
    delivered: number;
    overflow: number;
    utilization: number;
    yield: number;
    distance: number;
  }[];
  pilots: Pilot[];
  journal: Entry[];
  settings: { scope: string; version: number; value: Settings }[];
  activities: string[];
  routines: string[];
  changes: {
    id: string;
    scope: string;
    at: string;
    actor: string;
    reason: string;
    value: Settings;
    previous: Settings;
  }[];
};
const endpoint = "/admin/bots";
const time = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const errorText = (e: unknown) =>
  isAxiosError(e)
    ? (e.response?.data?.error ?? "Could not load commander data. Check admin access.")
    : "Request failed";
const state = (p: Pilot) =>
  !p.due
    ? "Eliminated"
    : p.policy.pause
      ? "Paused"
      : p.until && Date.parse(p.until) > Date.now()
        ? "Online"
        : "Away";
function Options({ items }: { items: Option[] }) {
  return (
    <ol>
      {items.map((o, i) => (
        <li key={i}>
          <b>{o.score}</b> {o.reason}
        </li>
      ))}
      {items.length === 0 && <li>No eligible orders</li>}
    </ol>
  );
}
export default function BotConsole() {
  const [report, set] = useState<Report>(),
    [failure, error] = useState(""),
    [busy, wait] = useState(false),
    [reload, refresh] = useState(0);
  const [pilot, select] = useState(""),
    [kind, filter] = useState(""),
    [subject, inspect] = useState(""),
    [region, search] = useState(""),
    [style, byStyle] = useState("");
  const [scope, group] = useState("global"),
    [editing, edit] = useState(false),
    [draft, update] = useState<Settings>({}),
    [why, reason] = useState(""),
    [undo, revert] = useState("");
  const [preview, show] = useState<{ id: string; rows: Option[] }>();
  const form = useRef<HTMLElement>(null);
  useEffect(() => {
    let current = true;
    api
      .get<Report>(endpoint, { params: { pilot, kind, subject } })
      .then((r) => {
        if (current) {
          set(r.data);
          error("");
        }
      })
      .catch((e) => {
        if (current) error(errorText(e));
      });
    return () => {
      current = false;
    };
  }, [pilot, kind, subject, reload]);
  useEffect(() => {
    if (editing) return;
    const sync = () => {
      if (!document.hidden) refresh((n) => n + 1);
    };
    const timer = window.setInterval(sync, 15000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [editing]);
  if (!report) return <p role="status">{failure || "Loading commanders…"}</p>;
  const { pilots, activities, journal, changes, settings } = report;
  const name = (id: string) =>
    pilots.find((p) => p.id === id)?.name ?? (id === "global" ? "All commanders" : id);
  const selected = pilots.find((p) => p.id === pilot);
  const affected = pilots.filter((p) => [p.id, p.routine, "global"].includes(scope) && p.due);
  const matches = pilots.filter(
    (p) =>
      (!style || p.style === style) &&
      [p.name, p.routine, p.skill, p.style, p.role, p.home?.x + ", " + p.home?.y]
        .join(" ")
        .toLowerCase()
        .includes(region.toLowerCase()),
  );
  function configure(key: string, restore = "") {
    edit(true);
    group(key);
    revert(restore);
    reason("");
    show(undefined);
    update(
      restore
        ? changes.find((c) => c.id === restore)!.previous
        : (settings.find((r) => r.scope === key)?.value ?? {}),
    );
    requestAnimationFrame(() => form.current?.scrollIntoView({ block: "start" }));
  }
  function patch(changes: Settings) {
    update({ ...draft, ...changes });
    show(undefined);
  }
  async function post(id?: string) {
    wait(true);
    error("");
    try {
      const version = settings.find((s) => s.scope === scope)?.version ?? 0;
      const result = await api.post(endpoint + (id ? "/preview" : ""), {
        id,
        scope,
        version,
        value: draft,
        reason: why,
        undo,
      });
      if (id) show({ id, rows: result.data });
      else {
        edit(false);
        refresh((n) => n + 1);
      }
    } catch (e) {
      error(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="command rivals">
      <header className="page-title">
        <div>
          <h1>Bot commanders</h1>
          <small>
            {pilots.filter((p) => state(p) === "Online").length} online ·{" "}
            {pilots.filter((p) => state(p) === "Away").length} away ·{" "}
            {pilots.filter((p) => state(p) === "Paused").length} paused ·{" "}
            {pilots.filter((p) => !p.due).length} eliminated
          </small>
        </div>
        <nav>
          <Link to="/admin">
            <ArrowLeft /> Admin
          </Link>
          <button className="control" onClick={() => refresh((n) => n + 1)}>
            <RefreshCw />
            Refresh
          </button>
          <button className="control" onClick={() => configure(pilot || "global")}>
            <SlidersHorizontal /> Tune or pause
          </button>
        </nav>
      </header>
      {failure && <p role="alert">{failure}</p>}
      <section className="well">
        <h2>Mining competition · 24h</h2>
        {report.scarcity && (
          <p>
            Within 15 ly now · {report.scarcity.mean} fields per colony · {report.scarcity.dry} of{" "}
            {report.scarcity.worlds} colonies have none
          </p>
        )}
        {!report.mining?.length && (
          <small>Waiting for the first ordinary mining fleet to return.</small>
        )}
        {report.mining?.map((m) => (
          <div className="r-line" key={String(m.bot)}>
            <strong>{m.bot ? "Bots" : "Humans"}</strong>
            <b>
              {m.contested} of {m.trips} contested ({Math.round((m.contested * 100) / m.trips)}%)
            </b>
            <span>
              {m.delivered.toLocaleString()} ore delivered · {m.utilization}% full · {m.yield}{" "}
              ore/ship/h · {m.distance} ly
            </span>
            <small>
              {m.overflow.toLocaleString()} overflow · {m.debris} debris trips · {m.empty} empty
            </small>
          </div>
        ))}
        <small>
          A trip counts once if another commander mined that deposit during travel or extraction.
          Regional belts and temporary discoveries are excluded.
        </small>
      </section>
      {report.conflict && (
        <section className="well">
          <h2>Commander conflict · 24h</h2>
          <p>
            {report.conflict.protected} of {report.conflict.active} commanders protected
            {report.conflict.nextExpiry && ` · Next expiry ${time(report.conflict.nextExpiry)}`}
          </p>
          {!report.conflict.launches.length && (
            <small>No hostile launches between commanders.</small>
          )}
          {report.conflict.launches.map((m) => (
            <div className="r-line" key={String(m.bot) + String(m.rival)}>
              <strong>
                {m.bot ? "Bots" : "Humans"} → {m.rival ? "bots" : "humans"}
              </strong>
              <span>
                Scans {m.scans} · Raids {m.raids} · Conquest attempts {m.conquests} · Reinforcements{" "}
                {m.reinforcements}
              </span>
              <small>
                {m.targets} {m.targets === 1 ? "target" : "targets"} · Up to {m.peak} combat{" "}
                {m.peak === 1 ? "fleet" : "fleets"} against one commander
              </small>
            </div>
          ))}
        </section>
      )}
      {editing && (
        <section ref={form} className="well tuning">
          <div className="r-line">
            <h2>{undo ? "Restore settings" : "Behaviour settings"}</h2>
            <button className="control" onClick={() => edit(false)}>
              Close
            </button>
          </div>
          <div className="r-line">
            <select
              aria-label="Apply to"
              disabled={!!undo}
              value={scope}
              onChange={(e) => configure(e.target.value)}
            >
              {["global", ...report.routines, ...pilots.map((p) => p.id)].map((k) => (
                <option key={k} value={k}>
                  {name(k)}
                </option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                disabled={!!undo}
                checked={!!draft.pause}
                onChange={(e) => patch({ pause: e.target.checked })}
              />{" "}
              Pause {affected.length} commanders
            </label>
          </div>
          <small>
            Existing missions, queues and researched automation continue. Resuming respects sleep
            schedules. Pauses and exclusions from broader groups still apply.
          </small>
          {undo ? (
            <code>{JSON.stringify(draft)}</code>
          ) : (
            <>
              <div className="r-line">
                {(["range", "reserve", "pace"] as const).map((k, i) => (
                  <label key={k}>
                    {["Search radius (ly)", "Home reserve (%)", "Action pace (%)"][i]}
                    <input
                      type="number"
                      placeholder="Inherit"
                      value={draft[k] ?? ""}
                      min={[12, 10, 60][i]}
                      max={[95, 75, 140][i]}
                      onChange={(e) => patch({ [k]: e.target.value ? +e.target.value : undefined })}
                    />
                  </label>
                ))}
                <label>
                  Temporary focus
                  <select
                    value={draft.focus ?? ""}
                    onChange={(e) =>
                      patch({
                        focus: e.target.value || undefined,
                        expires: e.target.value ? Date.now() + 86400000 : undefined,
                      })
                    }
                  >
                    <option value="">None</option>
                    {activities.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </label>
                {draft.focus && (
                  <label>
                    Expires
                    <input
                      type="datetime-local"
                      value={
                        draft.expires
                          ? new Date(draft.expires - 60000 * new Date().getTimezoneOffset())
                              .toISOString()
                              .slice(0, 16)
                          : ""
                      }
                      onChange={(e) => patch({ expires: Date.parse(e.target.value) })}
                    />
                  </label>
                )}
              </div>
              <small>
                Set priority from 40 to 160% or leave blank to inherit. Uncheck an activity to stop
                it.
              </small>
              <div className="r-weights">
                {activities.map((a) => (
                  <div key={a}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!draft.disabled?.includes(a)}
                        onChange={(e) =>
                          patch({
                            disabled: e.target.checked
                              ? draft.disabled?.filter((k) => k !== a)
                              : [...(draft.disabled ?? []), a],
                          })
                        }
                      />{" "}
                      {a}
                    </label>
                    <input
                      aria-label={a + " priority"}
                      type="number"
                      placeholder="—"
                      min={40}
                      max={160}
                      value={draft.weights?.[a] ?? ""}
                      onChange={(e) => {
                        const weights = { ...draft.weights };
                        if (e.target.value) weights[a] = +e.target.value;
                        else delete weights[a];
                        patch({ weights });
                      }}
                    />
                  </div>
                ))}
              </div>
              <button
                className="control"
                onClick={() => {
                  update({});
                  show(undefined);
                }}
              >
                Clear overrides
              </button>
            </>
          )}
          <div className="r-line">
            <input
              className="grow"
              placeholder="Reason for change"
              maxLength={180}
              value={why}
              onChange={(e) => reason(e.target.value)}
            />
            <button
              className="control primary"
              disabled={busy || why.trim().length < 3}
              onClick={() => post()}
            >
              Apply to {affected.length}
            </button>
          </div>
          <small>
            Preview priority changes on a recorded choice in the journal below. Previews only
            rescore saved candidates.
          </small>
        </section>
      )}
      <div className="r-grid">
        <section className="well">
          <div className="r-line">
            <input
              className="min-w-0 flex-1"
              aria-label="Find commander"
              placeholder="Name, skill, class or location"
              value={region}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label="Play style" value={style} onChange={(e) => byStyle(e.target.value)}>
              <option value="">All styles</option>
              {[...new Set(pilots.map((p) => p.style))].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          {!pilots.length && <p>Waiting for the first commander to finish setup.</p>}
          {matches.map((p) => (
            <button
              key={p.id}
              className="r-pilot"
              aria-pressed={pilot === p.id}
              onClick={() => {
                select(pilot === p.id ? "" : p.id);
                inspect("");
              }}
            >
              <span>
                <strong>{p.name}</strong>
                <b data-state={state(p)}>{state(p)}</b>
              </span>
              <small>
                {p.style} · {p.skill} skill · {p.routine} visits{" "}
                {p.home && "· [" + p.home.x + ", " + p.home.y + "]"}
              </small>
              <span>{p.goal || p.last?.message || "No orders yet"}</span>
              <small>
                {p.due && (p.until ? "Next check · " : "Next visit · ") + time(p.due)}{" "}
                {p.blocked > 0 && " · " + p.blocked + " blocked in 24h"}
              </small>
            </button>
          ))}
        </section>
        <section className="well">
          <div className="r-line">
            <h2>{selected?.name ?? "Decision journal"}</h2>
            <select
              aria-label="Filter activity"
              value={kind}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">All activity</option>
              {[...activities, "Blocked", "Wait", "Visit", "Rest", "Expired"].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            {pilot && (
              <button className="control" onClick={() => select("")}>
                All bots
              </button>
            )}
          </div>
          {selected && (
            <div className="r-info">
              <strong>
                {selected.role} · {selected.worlds} {selected.worlds === 1 ? "planet" : "planets"}
              </strong>
              <small>
                {selected.visits} visits · {selected.minutes} minutes budgeted this local day
              </small>
              <small>
                {selected.policy.range} ly · {selected.policy.reserve}% reserve ·{" "}
                {selected.policy.pace}% pace · Disabled{" "}
                {selected.policy.disabled?.join(", ") || "none"}
              </small>
              {selected.last && (
                <small>
                  Last order · {time(selected.last.at)} · {selected.last.message}
                </small>
              )}
            </div>
          )}
          {subject && (
            <div className="r-line">
              <small>Inspecting {subject}</small>
              <button className="control" onClick={() => inspect("")}>
                Clear
              </button>
            </div>
          )}
          {!journal.length && <p>No recorded decisions match this view.</p>}
          <div className="r-scroll">
            {journal.map((e) => {
              const { notes, alternatives, evidence: v, policy, version } = e.details;
              const location = (id: string) => {
                inspect(id);
                filter("");
                select("");
              };
              return (
                <details key={e.id}>
                  <summary>
                    <span>
                      <b data-state={e.kind}>{e.kind}</b> {name(e.pilot)} <time>{time(e.at)}</time>
                    </span>
                    {e.message}
                  </summary>
                  <div className="r-detail">
                    {e.outcome && <strong>Result · {e.outcome}</strong>}
                    {e.subject && (
                      <button className="control" onClick={() => location(e.subject!)}>
                        Inspect this target
                      </button>
                    )}
                    {e.considered?.map((c) => (
                      <small key={c}>Considered · {c}</small>
                    ))}
                    {v && (
                      <>
                        <small>
                          {v.name} [{v.x}, {v.y}] · {v.titanium} titanium · {v.silicate} silicate ·{" "}
                          {v.isotope} isotope · {v.flux} Flux
                        </small>
                        <small>
                          Home fleet ·{" "}
                          {Object.entries(v.ships)
                            .map(([k, n]) => n + " " + k)
                            .join(", ") || "none"}
                        </small>
                        {v.strategy && (
                          <>
                            <small>
                              {v.strategy.strategy} · {v.strategy.skill} skill · Keep{" "}
                              {v.strategy.reserve}% in reserve
                            </small>
                            <small>
                              Mining · {v.strategy.utilization}% of cargo capacity away ·{" "}
                              {v.strategy.trips
                                ? v.strategy.yieldPct +
                                  "% delivered across " +
                                  v.strategy.trips +
                                  " returns"
                                : "No recent deliveries"}{" "}
                              · ~{v.strategy.unmet} ore beyond available holds
                            </small>
                            <small>
                              Raids ·{" "}
                              {v.strategy.raids
                                ? v.strategy.profit +
                                  " net materials across " +
                                  v.strategy.raids +
                                  " raids"
                                : "No recent results"}{" "}
                              · {v.strategy.losses} in local ship losses over 6h
                            </small>
                            <small>
                              Fleet targets · {v.strategy.fighters} Fighters · {v.strategy.guards}{" "}
                              Sentinels
                              {v.strategy.bulwarks ? " · " + v.strategy.bulwarks + " Bulwarks" : ""}{" "}
                              · {v.strategy.miningGrowth} additional Miner equivalents
                            </small>
                            {v.strategy.enemy && (
                              <small>
                                {v.strategy.enemy.name} · {v.strategy.enemy.runs}{" "}
                                {v.strategy.enemy.runs === 1 ? "attack" : "attacks"} in 72h · mostly{" "}
                                {v.strategy.enemy.weapons} weapons ·{" "}
                                {v.strategy.enemy.damage.toLocaleString()} lost to ships and loot
                              </small>
                            )}
                          </>
                        )}
                        <div className="r-fields">
                          {v.fields.map((f) => (
                            <button
                              key={f.id}
                              title={f.available + " ore · " + f.miners + " miners"}
                              onClick={() => location(f.id)}
                            >
                              Field [{f.x}, {f.y}]
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                    {alternatives && (
                      <>
                        <strong>Priorities at decision time</strong>
                        <Options items={alternatives} />
                      </>
                    )}
                    {notes?.map((t, i) => (
                      <small key={i}>{t}</small>
                    ))}
                    {e.details.seed && (
                      <small>
                        Controller {e.details.controllerVersion} · Seed {e.details.seed}
                      </small>
                    )}
                    {e.receipt && <small>Receipt {e.receipt}</small>}
                    {policy && (
                      <small>
                        Rules {version?.split(":")[0]} · {policy.range} ly · {policy.reserve}%
                        reserve · {policy.pace}% pace ·{" "}
                        {Object.entries(policy.weights ?? {})
                          .map(([a, w]) => a + " " + w + "%")
                          .join(", ") || "Standard priorities"}{" "}
                        · Disabled {policy.disabled?.join(", ") || "none"}
                      </small>
                    )}
                    {editing && alternatives && affected.some((p) => p.id === e.pilot) && (
                      <button className="control" disabled={busy} onClick={() => post(e.id)}>
                        Preview new priorities
                      </button>
                    )}
                    {preview?.id === e.id && <Options items={preview.rows} />}
                  </div>
                </details>
              );
            })}
          </div>
        </section>
      </div>
      <section className="well">
        <h2>Settings history</h2>
        {!changes.length && <small>No changes recorded.</small>}
        {changes.map((c) => (
          <details key={c.id}>
            <summary>
              {name(c.scope)} · {c.reason} <time>{time(c.at)}</time>
            </summary>
            <div className="r-detail">
              <small>{c.actor}</small>
              <code>
                {JSON.stringify(c.previous)} → {JSON.stringify(c.value)}
              </code>
              <button className="control" onClick={() => configure(c.scope, c.id)}>
                <Undo2 />
                Restore previous settings
              </button>
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
