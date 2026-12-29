import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, Copy, Download, Play, Save, Upload } from "lucide-react";
import { isAxiosError } from "axios";
import api from "@/lib/api";
import {
  type Numbers,
  type Library,
  type Preset,
  type Scenario,
  type Result,
  type Revision,
  letter,
  download,
} from "./types";
import Report, { Styles } from "./Report";
import RegionalActivity from "./RegionalActivity";
import "./lab.css";

type Style = { activity: string; strategy: string; milestones: Numbers; last: Numbers };
const root = "/admin/balance";
function message(e: unknown) {
  if (isAxiosError(e)) return e.response?.data?.error || "Could not reach the Balance Lab.";
  return e instanceof Error ? e.message : "Unable to read this preset.";
}
export default function BalanceLab() {
  const [lib, setLib] = useState<Library>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api
      .get(root)
      .then(({ data }) => {
        if (!data?.fields) throw new Error("Admin sign-in required.");
        if (active) setLib(data);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="command balance-lab">
      <div className="page-title">
        <div>
          <h1>Balance Lab</h1>
          <small>Single-planet sandbox{lib && " · Live rules use " + lib.current.name}</small>
        </div>
        <Link to="/admin">
          <ArrowLeft />
          Admin panel
        </Link>
      </div>
      {lib ? (
        <Lab catalog={lib} />
      ) : error ? (
        <p role="alert">{error}</p>
      ) : (
        <small>Loading presets…</small>
      )}
    </div>
  );
}

// Preserve the speed stored in presets. Let playtesters edit the one-way
// time at a familiar distance, including when comparing saved revisions.
function editorField(field: Library["fields"][number]) {
  const identity = (n: number) => n;
  if (!field.key.startsWith("speed.")) return { ...field, display: identity, store: identity };
  const seconds = (speed: number) => Number((12 / speed).toPrecision(12));
  return {
    ...field,
    label: field.label.split(" · ")[0] + " · seconds per 12 ly",
    min: seconds(field.max),
    max: seconds(field.min),
    value: seconds(field.value),
    display: seconds,
    store: (n: number) => (n > 0 ? 12 / n : NaN),
  };
}

function Lab({ catalog: c }: { catalog: Library }) {
  const initial: Scenario = {
    stage: 0,
    rivals: 1,
    preset: c.current,
    source: "live",
    strategy: "Balanced",
    activity: "Active",
    playerClass: "Harvester",
  };
  const [runs, setRuns] = useState([initial, { ...initial, activity: "Casual" }]);
  const [saved, setSaved] = useState(c.saved);
  const [hours, setHours] = useState(168),
    [seed, setSeed] = useState("42");
  const [tab, setTab] = useState("Overview"),
    [group, setGroup] = useState("Economy");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [styles, setStyles] = useState<{ data: Style[]; key: string }>();
  const [report, setReport] = useState<{ data: Result[]; key: string }>();
  const input = {
    runs: runs.map(({ preset, strategy, activity, playerClass, stage, rivals }) => ({
      stage,
      rivals,
      preset,
      strategy,
      activity,
      playerClass,
    })),
    hours,
    seed: seed === "" ? null : Number(seed),
  };
  const key = JSON.stringify(input);
  const styleInput = { ...input, styles: true, runs: [input.runs[0]] };
  const styleKey = JSON.stringify(styleInput);
  const current = report?.key === key ? report.data : null;
  const groups = [...new Set(c.fields.map((f) => f.group)), "Differences"];
  const fields = c.fields.filter((f) =>
    group === "Differences"
      ? runs[0].preset.values[f.key] !== runs[1].preset.values[f.key]
      : f.group === group,
  );
  function change(i: number, patch: Partial<Scenario>) {
    setNotice("");
    setError("");
    setRuns((prev) => prev.map((r, j) => (i === j ? { ...r, ...patch } : r)));
  }
  async function task(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  function compareStyles() {
    void task(async () => {
      const { data } = await api.post<Style[]>(root + "/run", styleInput);
      if (!Array.isArray(data)) throw new Error("Sign in to the admin panel again.");
      setStyles({ data, key: styleKey });
    });
  }
  async function run() {
    await task(async () => {
      const { data } = await api.post<Result[]>(root + "/run", input);
      if (!Array.isArray(data)) throw new Error("Sign in to the admin panel again.");
      setReport({ data, key });
      if (tab === "Settings" || tab === "Play styles") setTab("Overview");
    });
  }
  useEffect(() => {
    const timer = setTimeout(() => void run(), 50);
    return () => clearTimeout(timer);
  }, []);
  function edit(i: number, patch: Partial<Preset>) {
    change(i, { preset: { ...runs[i].preset, ...patch }, source: "draft" });
  }
  function choose(i: number, source: string) {
    if (source === "live") return change(i, { preset: c.current, source });
    if (c.builtins[Number(source)])
      return change(i, { preset: c.builtins[Number(source)], source });
    void task(async () => {
      const { data } = await api.get<Preset>(root + "/revisions/" + source);
      if (data.base !== c.base) throw new Error("This revision belongs to an older rules version.");
      change(i, { preset: data, source });
    });
  }
  function save(i: number) {
    void task(async () => {
      const preset = runs[i].preset;
      const { data } = await api.post<Revision>(root + "/revisions", preset);
      setSaved((prev) => [data, ...prev]);
      change(i, { source: data.id, preset: { ...preset, name: data.name } });
      setNotice("Saved " + data.name + " · v" + data.revision + ". Live rules are unchanged.");
    });
  }
  function read(i: number, file: File) {
    void task(async () => {
      if (file.size > 100000) throw new Error("Choose an exported preset under 100 KB.");
      const { data } = await api.post<Preset>(root + "/validate", JSON.parse(await file.text()));
      change(i, { source: "draft", preset: data });
    });
  }
  function exportFile(i: number) {
    void task(async () => {
      const { data } = await api.post<Preset>(root + "/validate", runs[i].preset);
      download(data, "active");
      setNotice("Exported active.json for review. Deployment is a separate step.");
    });
  }
  return (
    <>
      <RegionalActivity />
      <fieldset disabled={busy} className="well lab-setup">
        {runs.map(({ strategy, preset, activity, source, playerClass, stage, rivals }, i) => (
          <div className="lab-run" key={i}>
            <b className={"lab-mark mark" + i}>{letter(i)}</b>
            <label>
              Preset
              <select value={source} onChange={(e) => choose(i, e.target.value)}>
                {source === "draft" && (
                  <option value="draft">{preset.name || "Untitled"} · draft</option>
                )}
                <option value="live">Live · {c.current.name}</option>
                <optgroup label="Built-in rules">
                  {c.builtins.map((p, j) => (
                    <option value={j} key={j}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                {!!saved.length && (
                  <optgroup label="Saved revisions">
                    {saved.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · v{p.revision}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label>
              Strategy
              <select value={strategy} onChange={(e) => change(i, { strategy: e.target.value })}>
                {Object.keys(c.strategies).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Activity
              <select value={activity} onChange={(e) => change(i, { activity: e.target.value })}>
                {Object.entries(c.visits).map(([k, v]) => (
                  <option key={k} value={k}>
                    {k} · {v ? v + "/day" : "24/7"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Class
              <select
                value={playerClass}
                onChange={(e) => change(i, { playerClass: e.target.value })}
              >
                {c.classes.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Region
              <select value={stage} onChange={(e) => change(i, { stage: Number(e.target.value) })}>
                {c.regions.map((r, j) => (
                  <option key={r.name} value={j}>
                    {r.name} · ×{r.ore}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Local rivals
              <select
                value={rivals}
                onChange={(e) => change(i, { rivals: Number(e.target.value) })}
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n || "None"}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ))}
        <div className="lab-actions">
          <button className="control" onClick={() => change(1, { ...runs[0] })}>
            <Copy />
            Copy A to B
          </button>
          <label>
            Duration
            <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {c.hours.map((h) => (
                <option key={h} value={h}>
                  {h < 24 ? h + " hours" : h === 24 ? "1 day" : h / 24 + " days"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Seed
            <input
              type="number"
              min={0}
              max={2147483647}
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
            />
          </label>
          <button className="control primary" onClick={run}>
            <Play />
            {busy ? "Working…" : "Run comparison"}
          </button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p className="lab-notice" role="status">
          {notice}
        </p>
      )}
      <nav aria-label="Balance Lab views" className="lab-nav">
        {["Overview", "Economy", "Curves", "Timeline", "Settings", "Play styles"].map((x) => (
          <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)}>
            {x}
          </button>
        ))}
      </nav>
      {tab === "Play styles" ? (
        <section className="well lab-curves">
          <div className="lab-row">
            <div>
              <h2>All play styles · A</h2>
              <small>
                {runs[0].preset.name} · {runs[0].playerClass} ·{" "}
                {hours >= 24 ? hours / 24 + "d" : hours + "h"} · Seed {seed}
              </small>
            </div>
            <button className="control primary" disabled={busy} onClick={compareStyles}>
              <Play />
              {busy ? "Working…" : "Run all 24"}
            </button>
          </div>
          {styles?.key === styleKey ? (
            <Styles rows={styles.data} />
          ) : (
            <small>
              Hold A’s class and preset fixed. Compare six strategies across all four activity
              schedules.
            </small>
          )}
        </section>
      ) : tab === "Settings" ? (
        <fieldset disabled={busy} className="well lab-settings">
          <div className="lab-row">
            <div>
              <h2>Preset editor</h2>
              <small>Save a new revision or change the name to start a separate series.</small>
            </div>
            <label>
              Show
              <select value={group} onChange={(e) => setGroup(e.target.value)}>
                {groups.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="lab-pair">
            {runs.map(({ preset }, i) => (
              <div key={i}>
                <label>
                  <span className={"mark" + i}>{letter(i)} · Preset name</span>
                  <input
                    value={preset.name}
                    maxLength={48}
                    onChange={(e) => edit(i, { name: e.target.value })}
                  />
                </label>
                <div className="lab-buttons">
                  <button className="control" onClick={() => save(i)}>
                    <Save />
                    Save revision
                  </button>
                  <button className="control" onClick={() => exportFile(i)}>
                    <Download />
                    Export
                  </button>
                  <label className="control lab-upload">
                    <Upload />
                    Import
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) read(i, file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <div className="lab-field">
            <strong>{group}</strong>
            <b className="mark0">A</b>
            <b className="mark1">B</b>
          </div>
          {fields.map(editorField).map((f) => (
            <div
              key={f.key}
              className={
                "lab-field " +
                (runs[0].preset.values[f.key] !== runs[1].preset.values[f.key] ? "diff" : "")
              }
            >
              <div>
                {f.label}
                <small>
                  {f.min} – {f.max} · Default {f.value}
                </small>
              </div>
              {runs.map(({ preset: p }, i) => (
                <input
                  key={i}
                  aria-label={letter(i) + " " + f.label}
                  type="number"
                  step={f.step}
                  min={f.min}
                  max={f.max}
                  value={Number.isFinite(p.values[f.key]) ? f.display(p.values[f.key]) : ""}
                  onChange={(e) =>
                    edit(i, { values: { ...p.values, [f.key]: f.store(e.target.valueAsNumber) } })
                  }
                />
              ))}
            </div>
          ))}
          {!fields.length && <p>Both presets have the same values.</p>}
          <div className="lab-row">
            <small>Rules {c.base} · Changes stay inside the lab.</small>
            <button className="control primary" onClick={run}>
              Run comparison
              <ArrowRight />
            </button>
          </div>
        </fieldset>
      ) : current ? (
        <Report data={current} runs={runs} tab={tab} hours={hours} seed={Number(seed)} />
      ) : (
        <div className="well lab-row">
          <span>
            {busy ? "Simulating both planets…" : "Run the updated settings to see results."}
          </span>
          <button disabled={busy} className="control primary" onClick={run}>
            Run comparison
            <ArrowRight />
          </button>
        </div>
      )}
      <details className="well lab-notes">
        <summary>Simulation rules & limits</summary>
        {runs.map((r, i) => (
          <p key={i}>
            {letter(i)} · {c.strategies[r.strategy]}
          </p>
        ))}
        <p>
          Each scheduled player starts with 10 minutes online, then checks in for five minutes at a
          time across a 16-hour day. Optimizer reacts immediately. Orders finish offline. Research
          unlocks apply, but templates never place automatic orders.
        </p>
        <p>
          Each run holds regional development fixed. One mining fleet, one Fighter wing and one
          Scanner can fly in parallel. Successful surveys and raids can reveal follow-up targets.
          Local rivals add sites and a seeded chance of sharing ore or losing a race. They do not
          simulate full accounts. Belts, post-battle wreck collection and idle asteroid rotation are
          excluded.
        </p>
        <p>
          Expansion ready means a Colony Ship and enough Flux for the next license. PvP, freight and
          additional colonies are excluded. Scores use each preset’s own prices.
        </p>
      </details>
    </>
  );
}
