import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CircleCheck, CircleDashed, CircleAlert, RefreshCw } from "lucide-react";
import api from "@/lib/api";

type Release = {
  build: number | null;
  commit: string | null;
  run: number | null;
  attempt: number | null;
  deployedAt: number | null;
};
type Candidate = Release & { status: string };
type Deployment = Candidate & {
  at: number | null;
  pulls: { number: number; issues: number[] }[];
  commits: string[];
  linksPending: boolean;
};
type Report = {
  live: Release | null;
  candidate: Candidate | null;
  pending: Candidate | null;
  paused: boolean;
  events: Deployment[];
  health: { checks: { name: string; status: string }[]; stale: boolean; at: number | null };
};

const labels: Record<string, string> = {
  manual: "Manual intervention required", failed: "Failed", testing: "Testing",
  building: "Building", awaiting: "Awaiting deployment", live: "Deployed",
  rolled_back: "Rolled back to", restored: "Restored", previous: "Previous release",
  frontend: "Frontend", backend: "API", worker: "Worker", bots: "Bots", db: "Database",
};
const utc = (seconds: number | null) => seconds
  ? new Date(seconds * 1000).toISOString().slice(0, 19).replace("T", " ") + " UTC"
  : "Time unavailable";

function Github({ path, children }: { path: string; children: string }) {
  return <a className="text-primary underline-offset-4 hover:underline" target="_blank"
    rel="noopener noreferrer" href={"https://github.com/SaHeL1337/solara-core-2/" + path}>
    {children}
  </a>;
}

function Build({ release }: { release: Release }) {
  const { build, run, attempt, commit } = release;
  return <div className="flex flex-wrap gap-x-4 gap-y-1 items-baseline">
    <strong>{build ? "Alpha #" + build : "Build unavailable"}</strong>
    {commit && <Github path={"commit/" + commit}>{commit.slice(0, 7)}</Github>}
    {run && <Github path={`actions/runs/${run}/attempts/${attempt}`}>
      {`Run ${run} · Attempt ${attempt}`}
    </Github>}
  </div>;
}

function History({ event }: { event: Deployment }) {
  return <li className="p-4 sm:px-5 grid gap-2">
    <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1">
      <div className="flex flex-wrap gap-x-2">
        <span className={event.status === "failed" ? "text-red-400" : "text-muted-foreground"}>
          {labels[event.status]}
        </span>
        <Build release={event} />
      </div>
      <small>{utc(event.at)}</small>
    </div>
    {event.linksPending && <small>Change links unavailable</small>}
    {event.pulls.map((pr) => <div key={pr.number} className="flex flex-wrap gap-x-4 text-sm">
      <Github path={"pull/" + pr.number}>{"PR #" + pr.number}</Github>
      {pr.issues.map((n) => <Github key={n} path={"issues/" + n}>{"Issue #" + n}</Github>)}
      {!pr.issues.length && <span className="text-muted-foreground">No linked issues</span>}
    </div>)}
    {event.commits.length > 1 && <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">{event.commits.length} commits</summary>
      <div className="mt-1 flex flex-wrap gap-x-4">
        {event.commits.map((sha) => <Github key={sha} path={"commit/" + sha}>{sha.slice(0, 7)}</Github>)}
      </div>
    </details>}
  </li>;
}

export default function Deployments() {
  const [data, setData] = useState<Report>();
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await api.get<Report>("/admin/deployments", { signal: controller.signal });
        setData(response.data);
      } catch {
        if (!controller.signal.aborted) setData(undefined);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, 60_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [refresh]);

  return <div className="command">
    <header className="page-title">
      <h1>Deployments</h1>
      <nav>
        <Link to="/admin"><ArrowLeft /> Admin panel</Link>
        <button type="button" className="control" disabled={loading}
          onClick={() => { setLoading(true); setRefresh(refresh + 1); }}>
          <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </nav>
    </header>
    {!data && <p role="status">{loading ? "Loading…" : "Deployment information unavailable."}</p>}
    {data && <>
      <section className="well divide-y divide-border">
        <div className="p-4 sm:p-5 grid gap-2">
          <h2 className="flex items-center gap-2">
            {data.live && <CircleCheck className="text-emerald-300" />} Live release
          </h2>
          {data.live ? <><Build release={data.live} /><small>{utc(data.live.deployedAt)}</small></>
            : <small>No confirmed release available</small>}
          {data.paused && <p className="text-amber-300">Automatic deployments paused</p>}
        </div>
        {[data.pending, data.candidate].map((item, index) => item &&
          <div className="p-4 sm:px-5 grid gap-2" key={index}>
            <h3 className={item.status === "failed" ? "text-red-400" : "text-amber-300"}>
              {labels[item.status]}
            </h3>
            {item.commit ? <Build release={item} /> : <small>Waiting for verification</small>}
          </div>)}
      </section>
      <section className="well p-4 sm:p-5 grid gap-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2>Service health</h2>
          <small>{data.health.stale && data.health.at ? "Stale · " : ""}{utc(data.health.at)}</small>
        </div>
        <ul className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {data.health.checks.map(({ name, status }) => {
            const unknown = data.health.stale || status === "unavailable";
            const Icon = unknown ? CircleDashed : status === "healthy" ? CircleCheck : CircleAlert;
            return <li key={name}>
              {labels[name]}
              <div className={`flex items-center gap-2 capitalize text-sm mt-1 ${unknown
                ? "text-muted-foreground" : status === "healthy" ? "text-emerald-300" : "text-red-400"}`}>
                <Icon /> {data.health.stale && data.health.at ? "Stale" : status}
              </div>
            </li>;
          })}
        </ul>
      </section>
      <section className="well">
        <h2 className="p-4 sm:px-5 border-b border-border">Deployment history</h2>
        {!data.events.length && <small className="p-4">No deployments recorded</small>}
        <ol className="divide-y divide-border">
          {data.events.map((item, i) => <History key={`${item.commit}-${item.at}-${i}`} event={item} />)}
        </ol>
      </section>
    </>}
  </div>;
}
