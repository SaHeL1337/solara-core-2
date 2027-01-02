import { databaseReady, gameHealth, processingReady } from "./readiness";
import fs from "node:fs/promises";
import type { RequestHandler } from "express";

// The host exports a few small, atomic JSON projections into a read-only mount.
// Never forward unknown fields, host errors or arbitrary strings.
export async function observation(file: "deployment" | "workflow" | "changes" | "health") {
  try {
    return JSON.parse(await fs.readFile(`/run/solara-release/${file}.json`, "utf8"));
  } catch {
    return null;
  }
}

const positive = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
const sha = (s: unknown) => typeof s === "string" && /^[0-9a-f]{40}$/.test(s) ? s : null;
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const identity = (entry: any) => ({
  commit: sha(entry?.commit), run: positive(entry?.run), attempt: positive(entry?.attempt),
  build: positive(entry?.build), deployedAt: positive(entry?.deployedAt),
});
const statuses = ["manual", "failed", "testing", "building", "awaiting", "live", "restored",
  "rolled_back", "previous"];
const entry = (item: any) => ({
  ...identity(item),
  status: statuses.includes(item?.status) ? item.status : "unknown",
  at: positive(item?.at),
});
const stale = (stamp: unknown) => !positive(stamp) || Math.abs(Date.now() / 1000 - Number(stamp)) > 180;

export function dashboard(state: any, workflow: any, links: any, health: any) {
  const checks = ["frontend", "backend", "worker", "bots", "db"].map((name) => {
    const status = health?.checks?.[name];
    return { name, status: ["healthy", "unhealthy"].includes(status) ? status : "unavailable" };
  });
  const live = identity(state?.live);
  const recent = entry(workflow?.candidate);
  const pending = state?.pending ? entry(state.pending) : null;
  const candidate = !stale(workflow?.at) && recent.commit && recent.commit !== live.commit &&
    recent.commit !== state?.floor && recent.commit !== pending?.commit &&
    (recent.build ?? 0) > Math.max(live.build ?? 0, pending?.build ?? 0) ? recent : null;
  const events = array(state?.events).slice(0, 20).map((item: any) => {
    const range = links?.[`${sha(item?.base)}...${sha(item?.commit)}`];
    return {
      ...entry(item),
      commits: array(range?.commits).map(sha).filter(Boolean),
      pulls: array(range?.pulls).map((pr: any) => ({
        number: positive(pr?.number), issues: array(pr?.issues).map(positive).filter(Boolean),
      })).filter((pr) => pr.number),
      linksPending: Boolean(sha(item?.base)) && !range,
    };
  });
  return {
    live: live.commit ? live : null, paused: state?.paused === true, candidate, pending, events,
    game: gameHealth(health?.game),
    health: { checks, at: positive(health?.at), stale: stale(health?.at) },
  };
}

export const deployments: RequestHandler = async (_req, res) => {
  const data = await Promise.all([observation("deployment"), observation("workflow"),
    observation("changes"), observation("health")]);
  res.set("Cache-Control", "private, no-store").json(dashboard(...data));
};

export const version: RequestHandler = async (_req, res) => {
  const state = await observation("deployment");
  const { build, deployedAt } = identity(state?.live);
  const releases = array(state?.releases).slice(0, 10).flatMap((release: any) => {
    const { build, deployedAt } = identity(release);
    const summary = release?.summary;
    if (!build || !deployedAt || deployedAt > 8_640_000_000_000 ||
        typeof summary !== "string" || !summary.trim() || summary.length > 1000) return [];
    return [{ build, deployedAt, summary }];
  });
  res.set("Cache-Control", "no-store").json({ build, deployedAt, releases });
};

export const ready: RequestHandler = async (_req, res) => {
  const [connected, health] = await Promise.all([databaseReady(), observation("health")]);
  const ok = connected && processingReady(health?.game, Math.floor(Date.now() / 1000), process.uptime());
  res.set("Cache-Control", "no-store").status(ok ? 200 : 503).type("text/plain").end(ok ? "OK" : "Unavailable");
};
