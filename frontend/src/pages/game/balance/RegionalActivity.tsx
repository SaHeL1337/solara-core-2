import { useState } from "react";
import { Link } from "react-router-dom";
import api from "@/lib/api";
import { duration, number } from "./types";

type Stage = {
  name: string;
  level: number;
  ore: number;
  systems: number;
  example?: { name: string; x: number; y: number; score: number };
  pirates: number;
  signals: number;
  fields: number;
  loot: number;
};
type Activity = {
  stage: number;
  kind: string;
  attempts: number;
  wins: number;
  cargo: number;
  flux: number;
};
type Report = { since: string; now: string; passive: number; stages: Stage[]; traffic: Activity[] };
const names: Record<string, string> = {
  PIRATE: "Pirate raids",
  SIGNAL: "Surveys",
  EXPEDITION:"Black hole expeditions",
  FIELD: "Asteroids",
  CACHE: "Caches",
  VEIN: "Deposits",
  WRECK: "Salvage",
};

export default function RegionalActivity() {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  async function load() {
    if (pending) return;
    setPending(true);
    setError(false);
    try {
      setReport((await api.get<Report>("/admin/balance/regions")).data);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  const active = report?.traffic.reduce((n, r) => n + r.cargo, 0) ?? 0;
  const share = active / Math.max(1, active + (report?.passive ?? 0));
  return (
    <details
      className="well lab-notes"
      onToggle={(e) => {
        if (e.currentTarget.open && !report) void load();
      }}
    >
      <summary>Live universe · Regional activity</summary>
      <div className="flex items-center justify-between gap-2 my-3">
        <small>
          {report
            ? `Last ${duration((Date.parse(report.now) - Date.parse(report.since)) / 1000)} · All commanders including bots`
            : "Public supply and completed expeditions"}
        </small>
        <button className="control" disabled={pending} onClick={load}>
          {pending ? "Loading…" : "Refresh"}
        </button>
      </div>
      {error && <p role="alert">Regional data unavailable. Try refreshing.</p>}
      {report && (
        <>
          <div className="flex flex-wrap justify-between gap-2 font-semibold">
            <span className="text-primary">
              {number(active)} active · {Math.round(share * 100)}%
            </span>
            <span className="text-teal-300">~{number(report.passive)} passive</span>
          </div>
          <div className="my-2 h-2 rounded overflow-hidden bg-teal-300/70">
            <div className="bg-primary h-full" style={{ width: share * 100 + "%" }} />
          </div>
          <small>
            Gross cargo returned from map events and mining versus sampled mine output before
            overflow. Excludes PvP. Up to 24 hours of history.
          </small>
          <h2 className="mt-4">Public targets now</h2>
          <div className="lab-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Stage",
                    "Systems",
                    "Fields",
                    "Available ore",
                    "Signals",
                    "Pirates",
                    "Loot",
                    "Highest score",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.stages.map((s) => (
                  <tr key={s.name}>
                    <td>
                      {s.name} · {s.level}+
                    </td>
                    <td>{number(s.systems)}</td>
                    <td>{s.fields}</td>
                    <td>{number(s.ore)}</td>
                    <td>{s.signals}</td>
                    <td>{s.pirates}</td>
                    <td>{number(s.loot)}</td>
                    <td>
                      {s.example ? (
                        <Link
                          className="text-primary"
                          to={`/map?x=${s.example.x}&y=${s.example.y}`}
                        >
                          {s.example.name} · {s.example.score.toFixed(2)} ↗
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2 className="mt-4">Completed expeditions</h2>
          {report.traffic.length === 0 ? (
            <p>Waiting for the first results.</p>
          ) : (
            <div className="lab-scroll">
              <table>
                <thead>
                  <tr>
                    {["Activity", "Stage", "Success", "Rate", "Avg. cargo / trip", "Flux"].map(
                      (h) => (
                        <th key={h}>{h}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {report.traffic.map((t) => (
                    <tr key={t.stage + t.kind}>
                      <td>{names[t.kind] ?? t.kind}</td>
                      <td>{report.stages[t.stage].name}</td>
                      <td>
                        {t.wins} / {t.attempts}
                      </td>
                      <td>{Math.round((t.wins / t.attempts) * 100)}%</td>
                      <td>{number(t.cargo / t.attempts)}</td>
                      <td>{number(t.flux)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <small>
            Success means winning a raid, decoding a signal or recovering cargo. Targets keep their
            spawn stage until they disappear.
          </small>
        </>
      )}
    </details>
  );
}
