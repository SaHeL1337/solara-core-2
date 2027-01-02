import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { duration, formatNumber } from "@/lib/utils";

const names = {
  worker: "Game ticks",
  bots: "Bot ticks",
  buildings: "Construction",
  ships: "Ship production",
  research: "Research",
  arrivals: "Fleet arrivals",
  returns: "Fleet returns",
  production: "Production and automation",
  settlement: "Freight and market",
  api_errors: "API errors",
  database: "Database access",
  sampling: "Health sampling",
};

type Check = {
  name: keyof typeof names;
  status: "healthy" | "warning" | "critical" | "disabled" | "unavailable";
  overdue: number | null;
  oldestSeconds: number | null;
  lastSuccess: number | null;
};

export type ProcessingReport = {
  status: "healthy" | "degraded" | "critical" | "stale";
  at: number | null;
  checks: Check[];
};

const unknown = [CircleDashed, "text-muted-foreground"] as const;
const warning = [CircleAlert, "text-amber-300"] as const;
const indicators = {
  healthy: [CircleCheck, "text-emerald-300"],
  critical: [CircleAlert, "text-red-400"],
  warning, degraded: warning, stale: unknown, unavailable: unknown, disabled: unknown,
} as const;

function State({ value }: { value: ProcessingReport["status"] | Check["status"] }) {
  const [Icon, color] = indicators[value];
  return <span className={`inline-flex items-center gap-1.5 capitalize text-sm font-medium ${color}`}>
    <Icon aria-hidden="true" /> {value}
  </span>;
}

function Checks({ items, now }: { items: Check[]; now: number }) {
  return <ul className="divide-y divide-border">
    {items.map(({ name, status, overdue, oldestSeconds, lastSuccess }) =>
      <li key={name} className="flex items-center justify-between flex-wrap gap-x-4 gap-y-1 px-4 sm:px-5 py-3">
        <div className="flex flex-1 items-center flex-wrap gap-x-3 gap-y-1 justify-between sm:justify-start">
          <strong>{names[name]}</strong>
          <State value={status} />
        </div>
        {status !== "disabled" && (overdue !== null || lastSuccess) &&
          <small className="w-full sm:w-auto tabular-nums">
            {overdue !== null && <span>
              {formatNumber(overdue)}{overdue >= 1000 && "+"} overdue
              {overdue > 0 && oldestSeconds !== null && ` · Oldest ${duration(oldestSeconds)}`}
            </span>}
            {lastSuccess && <span>
              {overdue !== null && " · "}Last success {duration(now - lastSuccess)} ago
            </span>}
          </small>}
      </li>)}
  </ul>;
}

export default function GameHealth({ report }: { report?: ProcessingReport }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  const stale = !report?.at || report.status === "stale";
  const needsAttention = (check: Check) =>
    !["healthy", "disabled"].includes(check.status) || (check.overdue ?? 0) > 0;
  const checks = stale ? [] : report.checks;
  const visible = checks.filter(needsAttention).sort((a, b) =>
    Number(b.status === "critical") - Number(a.status === "critical"));
  const rest = checks.filter((check) => !needsAttention(check));

  return <section className="well divide-y divide-border" aria-labelledby="processing-title">
    <div className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="processing-title">Game processing</h2>
        <span role="status" className="flex">
          <State value={report?.at ? report.status : "unavailable"} />
        </span>
      </div>
      <small>{report?.at ? `Sampled ${duration(now - report.at)} ago` : "Waiting for a sample"}</small>
    </div>
    {visible.length > 0 && <Checks items={visible} now={now} />}
    {rest.length > 0 && <details>
      <summary className="cursor-pointer px-4 sm:px-5 py-3 text-primary text-sm font-medium">
        {visible.length ? "Other checks" : "Processing checks"} ({rest.length})
      </summary>
      <Checks items={rest} now={now} />
    </details>}
  </section>;
}
