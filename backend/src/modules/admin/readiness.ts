import { probePool } from "../jobs/health";

const queues = ["arrivals", "returns", "buildings", "ships", "research"] as const;
const core = new Set(["worker", "sampling", ...queues]);
const checks = ["worker", "bots", ...queues, "production", "settlement", "api_errors", "database", "sampling"] as const;
const stamp = (value: unknown, now: number): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= now + 5 ? value : null;

// All health data crossing the host boundary goes through a fixed allowlist.
// The monitor and reporter sample independently, roughly once a minute each.
export function gameHealth(game: any, now = Math.floor(Date.now() / 1000)) {
  const at = stamp(game?.at, now);
  const stale = !at || now - at > 180;
  const rows = checks.map(name => {
    const lastSuccess = stamp(game?.lastSuccess?.[name], now);
    const incident = game?.incidents?.[name];
    const due = game?.overdue?.[name];
    const count = queues.some(q => q === name) && Number.isSafeInteger(due?.count)
      && due.count >= 0 && due.count <= 1000 ? Number(due.count) : null;
    const delay = count && Number.isSafeInteger(due?.oldestSeconds) && due.oldestSeconds > 0
      ? Number(due.oldestSeconds) : null;
    // A projection may be recent even if the worker has since stopped.
    // Allow one reporting interval beyond the monitor's 180-second cutoff.
    const expired = core.has(name) && lastSuccess && now - lastSuccess > 240;
    const status = stale ? "unavailable"
      : name === "bots" && game?.botsEnabled === false ? "disabled"
      : expired || incident === "critical" ? "critical"
      : incident === "warning" ? "warning"
      : !lastSuccess ? "unavailable" : "healthy";
    return { name, status, lastSuccess, overdue: stale ? null : count, oldestSeconds: stale ? null : delay };
  });
  const status = stale ? "stale"
    : rows.some(r => r.status === "critical") ? "critical"
    : rows.some(r => r.status === "warning" || r.status === "unavailable") ? "degraded" : "healthy";
  return { at, status, checks: rows };
}

export function processingReady(game: unknown, now: number, uptime: number) {
  const report = gameHealth(game, now);
  if (report.status === "critical") return false;
  // Allow the two host samplers to catch up on startup. A missing sample
  // cannot mask a known failure, or leave readiness green indefinitely.
  if (!report.at) return uptime < 180;
  if (report.status === "stale") return false;
  return uptime < 180 || report.checks.every(({ name, lastSuccess }) => !core.has(name) || lastSuccess !== null);
}

// Fixed-cost probe even under concurrent requests. Never query gameplay
// tables on behalf of an anonymous visitor.
export function cachedProbe(check: () => Promise<unknown>) {
  let expires = 0;
  let cached: Promise<boolean> | undefined;
  return () => {
    if (!cached || Date.now() >= expires) {
      expires = Date.now() + 5000;
      cached = check().then(() => true, () => false);
    }
    return cached;
  };
}

const db = probePool();
export const databaseReady = cachedProbe(() => db.query("SELECT 1"));
