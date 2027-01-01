import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { isNight } from "@/lib/night";
import { Link } from "react-router-dom";
import { ShieldAlert, Radar, Crosshair, Orbit, Swords, ChevronRight } from "lucide-react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { timeLeft, type ActiveConquest } from "@/pages/game/conquest";
import "./defense.css";

type Target = { id: string; name: string; x: number; y: number };
type Incoming = {
  id: string;
  missionType: "ATTACK" | "HOLD" | "CONQUER" | "SCAN";
  target: Target;
  arrivalTime: string;
  operateAt: string | null;
  commander: string | null;
};
type Raid = {
  id: string;
  wormholeId: string;
  target: Target;
  strength: number;
  defense: number;
  arrivesAt: string;
};
type Feed = {
  recent?: { title: string; createdAt: string } | null;
  incoming: Incoming[];
  sieges: ActiveConquest[];
  operations: ActiveConquest[];
  raids: Raid[];
  offset: number;
  failed: boolean;
};
const empty: Feed = { incoming: [], sieges: [], operations: [], raids: [], offset: 0, failed: false };
const Defense = createContext(empty);
export const useDefense = () => useContext(Defense);

export function DefenseProvider({ children }: { children: ReactNode }) {
  const [feed, setFeed] = useState(empty);
  useEffect(() => {
    let timer: number, request: AbortController | undefined;
    async function check() {
      clearTimeout(timer);
      request?.abort();
      if (document.hidden) return;
      const controller = new AbortController();
      request = controller;
      try {
        const { data } = await api.get("/fleet/alerts", { signal: controller.signal, timeout: 10000 });
        if (!controller.signal.aborted)
          setFeed({ ...data, offset: Date.parse(data.serverTime) - Date.now(), failed: false });
      } catch {
        if (!controller.signal.aborted) setFeed((prev) => ({ ...prev, failed: true }));
      }
      if (!controller.signal.aborted) timer = window.setTimeout(check, 4000);
    }
    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return <Defense.Provider value={feed}>{children}</Defense.Provider>;
}

function count(feed: Feed) {
  return feed.sieges.length + feed.incoming.length + feed.raids.length;
}

export function DefenseBadge() {
  const feed = useDefense();
  const total = count(feed);
  if (!total && !feed.failed) return null;
  const label = feed.failed
    ? "Alerts offline"
    : feed.sieges.length && total === 1
      ? "Under siege"
      : total === 1
        ? "Incoming"
        : "Threats";
  return (
    <Link
      className="defense-badge"
      aria-label={label + " · " + total + " defense alerts"}
      title="View empire defense"
      to="/dashboard#defense"
      onClick={() => document.getElementById("defense")?.scrollIntoView()}
    >
      <ShieldAlert size={20} />
      <span>{label}</span>
      {total || "!"}
    </Link>
  );
}

export function DefenseAlerts({ now: local }: { now: number }) {
  const feed = useDefense();
  const { user, selectedPlanet, selectPlanet } = useGame();
  const total = count(feed),
    now = local + feed.offset;
  const report = feed.recent && (
    <Link className="defense-recent" to="/messages?filter=defense">
      <ShieldAlert size={18} />
      <span>Recent defense report · {feed.recent.title}</span>
      <ChevronRight size={16} />
    </Link>
  );
  if (!total && !feed.failed) return report ?? null;
  return (
    <section id="defense" className="defense-panel" aria-label="Empire defense">
      <h2 aria-live="polite">
        <ShieldAlert size={21} />
        Empire defense{" "}
        <span>
          {total} active {total === 1 ? "threat" : "threats"}
        </span>
      </h2>
      {feed.failed && <p role="status">Defense updates unavailable. Retrying…</p>}
      {feed.sieges.map((c) => (
        <Link className="defense-row" key={c.id} to={"/conquest/" + c.spaceObjectId}>
          <Swords />
          <div>
            <strong>
              Under siege <b>{c.name}</b>
            </strong>
            <small>
              {c.initiatorName} · {c.totalHoldingPopulation} occupation strength · {c.progress}% enemy
              control{c.paused && " · Paused until 08:00 UTC"}
            </small>
          </div>
          <div className="defense-time">
            <small>{c.failing ? "Siege collapse in" : "Planet falls in"}</small>
            <b>{timeLeft(c.resolutionAt, now)}</b>
          </div>
          <span>
            View siege <ChevronRight size={16} />
          </span>
        </Link>
      ))}
      {feed.incoming.map((f) => {
        const { target: t, missionType: m } = f,
          probe = m === "SCAN",
          help = m === "HOLD";
        const scanning = probe && !!f.operateAt && Date.parse(f.operateAt) <= now;
        const source =
          selectedPlanet && selectedPlanet.id !== t.id
            ? selectedPlanet
            : user?.planets.find((p) => p.id !== t.id);
        const siege = feed.sieges.some((c) => c.spaceObjectId === t.id);
        const guard = source && !probe && !siege && !help;
        const label = probe
          ? scanning
            ? "Being probed"
            : "Probes inbound"
          : help
            ? "Enemy reinforcements"
            : m === "CONQUER"
              ? "Invasion inbound"
              : "Attack inbound";
        return (
          <Link
            key={f.id}
            className="defense-row"
            data-probe={probe}
            to={
              probe
                ? "/shipyard"
                : siege || help
                  ? "/conquest/" + t.id
                  : guard
                    ? "/fleet?action=SUPPORT&targetX=" + t.x + "&targetY=" + t.y
                    : "/map?x=" + t.x + "&y=" + t.y
            }
            onClick={() => {
              if (probe) selectPlanet(t.id);
              else if (guard) selectPlanet(source.id);
            }}
          >
            {probe ? <Radar /> : <Crosshair />}
            <div>
              <strong>
                {label} <b>{t.name}</b>
              </strong>
              <small>
                {!probe && !help && isNight(Date.parse(f.arrivalTime)) && "Night defense +100% · "}
                {probe
                  ? "Stationed probes resist espionage"
                  : (f.commander || "Unknown commander") + " · [" + t.x + ", " + t.y + "]"}
              </small>
            </div>
            <div className="defense-time">
              <small>{scanning ? "Scan ends in" : "Arrival in"}</small>
              <b>{timeLeft(probe && !scanning && f.operateAt ? f.operateAt : f.arrivalTime, now)}</b>
            </div>
            <span>
              {probe ? "Shipyard" : siege || help ? "View siege" : guard ? "Send guard" : "View map"}{" "}
              <ChevronRight size={16} />
            </span>
          </Link>
        );
      })}
      {feed.raids.map((r) => (
        <Link className="defense-row" key={r.id} to={"/wormholes?event=" + r.wormholeId}>
          <Orbit />
          <div>
            <strong>
              Wormhole raid <b>{r.target.name}</b>
            </strong>
            <small>
              {r.strength} incoming strength · {Math.floor(r.defense)} defense ·{" "}
              {r.defense >= r.strength ? "Holding" : "Outmatched"}
            </small>
          </div>
          <div className="defense-time">
            <small>Impact in</small>
            <b>{timeLeft(r.arrivesAt, now)}</b>
          </div>
          <span>
            View rift <ChevronRight size={16} />
          </span>
        </Link>
      ))}
      {report}
    </section>
  );
}
