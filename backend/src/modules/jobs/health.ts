import { rename, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import { botsEnabled } from "../bots/universe";

type Queue = "arrivals" | "returns" | "buildings" | "ships" | "research";
type Job = Queue | "worker" | "production" | "settlement";
const lastSuccess: Partial<Record<Job, number>> = {};
const failures = new Map<Job, number[]>();
const seconds = () => Math.floor(Date.now() / 1000);

export function completed(job: Job) {
  lastSuccess[job] = seconds();
}

// Several orders can fail in one batch. Count distinct 15-second periods,
// retaining only enough evidence to identify a repeated failure.
export function deferred(job: Job) {
  const period = Math.floor(seconds() / 15);
  const recent = failures.get(job) ?? [];
  if (recent[0] !== period) failures.set(job, [period, ...recent.slice(0, 2)]);
}

export function evidence() {
  const at = seconds();
  return {
    at, botsEnabled: botsEnabled(), lastSuccess: { ...lastSuccess },
    repeated: [...failures].filter(([, periods]) => periods[2] >= Math.floor(at / 15) - 11)
      .map(([job]) => job),
  };
}

// A separate one-connection pool bounds monitoring load even if the primary
// Prisma pool is busy. No locks, settlement calls or changes to game state.
export function probePool() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1, connectionTimeoutMillis: 750, statement_timeout: 750, query_timeout: 1000,
    allowExitOnIdle: true, options: "-c default_transaction_read_only=on",
  });
  // An idle client can disconnect between observations. pg removes it from
  // the pool. Recheck on the next sample rather than crashing the worker.
  pool.on("error", () => {});
  return pool;
}

// Match the due paths in job.service, mining.service and production. An
// inbound miner can be late, but the original arrival time of a working
// miner is not a deadline. Ship batches advance startedAt after each hull.
export async function overdue(pool: Pool, now = new Date()) {
  const { rows } = await pool.query<{ name: Queue; count: number; oldest: number | null }>(`
    WITH due AS (
      (SELECT 'arrivals' AS name, "arrivalTime" AS deadline FROM "FleetMovement"
       WHERE status IN ('EN_ROUTE','OPERATING') AND "arrivalTime" <= $1
         AND (status = 'EN_ROUTE' OR "missionType" <> 'MINE' OR "targetId" IS NULL)
       ORDER BY deadline LIMIT 1000)
      UNION ALL
      (SELECT 'returns', "returnArrivalTime" FROM "FleetMovement"
       WHERE status = 'RETURNING' AND "returnArrivalTime" <= $1
       ORDER BY "returnArrivalTime" LIMIT 1000)
      UNION ALL
      (SELECT 'buildings', "finishedAt" FROM "BuildingQueue"
       WHERE status IN ('PENDING','BUILDING') AND "finishedAt" <= $1
       ORDER BY "finishedAt" LIMIT 1000)
      UNION ALL
      (SELECT 'ships', "startedAt" + "durationSec" * interval '1 second' AS deadline
       FROM "ShipQueue" WHERE status = 'BUILDING' AND "pausedAt" IS NULL
         AND "startedAt" <= $1 AND "durationSec" > 0 AND "completedCount" < quantity
         AND "startedAt" + "durationSec" * interval '1 second' <= $1
       ORDER BY deadline LIMIT 1000)
      UNION ALL
      (SELECT 'research', "finishedAt" FROM "ResearchQueue"
       WHERE status = 'BUILDING' AND "finishedAt" <= $1 ORDER BY "finishedAt" LIMIT 1000)
    )
    SELECT name, count(*)::int AS count, extract(epoch FROM min(deadline))::float8 AS oldest
    FROM due GROUP BY name`, [new Date(+now - 30_000).toISOString()]);
  return Object.fromEntries(rows.map(({ name, count, oldest }) => [
    name, { count, oldestSeconds: Math.floor(+now / 1000 - Number(oldest)) },
  ]));
}

export function startSampling() {
  if (!process.env.WORKER_HEARTBEAT) return;
  const pool = probePool();
  const path = "/tmp/game-health.json";
  async function sample() {
    try {
      const backlog = await overdue(pool).catch(() => null);
      await writeFile(path + ".tmp", JSON.stringify({ ...evidence(), backlog }));
      await rename(path + ".tmp", path);
    } catch {
      console.error("Game health snapshot unavailable");
    } finally {
      setTimeout(sample, 15_000).unref();
    }
  }
  void sample();
}
