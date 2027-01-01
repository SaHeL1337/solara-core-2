import { useDefense } from "@/components/game/DefenseAlerts";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, ShieldAlert, Orbit, ArrowRight } from "lucide-react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { formatNumber, formatTime } from "@/lib/utils";
import "./rifts.css";

type Position = { id: string; name: string; x: number; y: number };
type Raid = {
  id: string;
  target: Position;
  launchedAt: string;
  arrivesAt: string;
  strength: number;
  mine: boolean;
  defense?: number;
};
export type Squadron = Record<string, number>;
export type RiftBattle = {
  at: number;
  level: number;
  mark: number;
  assault: boolean;
  won: boolean;
  draw: boolean;
  allies: Squadron;
  enemy: Squadron;
  left: Squadron;
  remaining: Squadron;
};
export type Rift = Position & {
  legacy: boolean;
  effort: number;
  allies: Squadron;
  garrison: Squadron;
  battles: RiftBattle[];
  waves: { mark: number; enemy: Squadron }[];
  next: RiftBattle | null;
  poolAtClosure: number | null;
  threatLevel: number;
  phase: string;
  distance: number;
  radius: number;
  pool: number;
  power: number;
  progress: number;
  joined: boolean;
  colonies: string[];
  raids: Raid[];
  advancesAt: string;
  nextWaveAt: string | null;
  closesAt: string | null;
  commanders: {
    name: string;
    mine: boolean;
    strength: number;
    inbound: number;
    share: number;
    combatShare: number;
    reward: number;
    qualified: boolean;
  }[];
};
export type Profile = {
  closures: number;
  assists: number;
  highest: number;
  flux: number;
  defenses: number;
  solo: boolean;
};
type State = { data: Rift[]; serverTime: string; protectedUntil: string | null; profile: Profile };
export function useRifts(watching = false) {
  const { selectedPlanet, user } = useGame();
  const [state, setState] = useState<State>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const id = selectedPlanet?.id;
  useEffect(() => {
    let timer: number,
      offset = 0;
    let controller: AbortController | undefined;
    async function load() {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden) return;
      const request = new AbortController();
      controller = request;
      let delay = 15000;
      try {
        const { data } = await api.get<State>(
          "/map/wormholes" + (id ? "?planetId=" + encodeURIComponent(id) : ""),
          { signal: request.signal },
        );
        if (request.signal.aborted) return;
        offset = Date.parse(data.serverTime) - Date.now();
        setClock(Date.now() + offset);
        if (watching) {
          for (const r of data.data) {
            if (!r.next) continue;
            // Keep the normal refresh cadence until a battle is due, then check
            // for the committed result over the worker’s five-second interval.
            const due = r.next.at - Date.parse(data.serverTime);
            if (due > -10000) delay = Math.min(delay, Math.max(1800, due + 700));
          }
        }
        setState(data);
        setFailed(false);
      } catch {
        if (!request.signal.aborted) setFailed(true);
      }
      if (!request.signal.aborted) timer = window.setTimeout(load, delay);
    }
    void load();
    const clock = setInterval(() => setClock(Date.now() + offset), 1000);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearTimeout(timer);
      clearInterval(clock);
      controller?.abort();
      document.removeEventListener("visibilitychange", load);
    };
  }, [id, revision, watching]);
  // Account state refreshes on launch, even between rift polls.
  const expiry = user?.graceUntil === undefined ? state?.protectedUntil : user.graceUntil;
  const shield = expiry && Date.parse(expiry) > clock ? expiry : null;
  return { state, failed, now: clock, shield, reload: () => setRevision((r) => r + 1) };
}

export function remaining(iso: string, now: number) {
  const s = Math.ceil((Date.parse(iso) - now) / 1000);
  if (s <= 0) return "Updating…";
  return s >= 86400
    ? Math.floor(s / 86400) + "d " + Math.floor((s % 86400) / 3600) + "h"
    : formatTime(s);
}
export function RaidWarning({ raid, now }: { raid: Raid; now: number }) {
  return (
    <div className="raid-alert">
      <ShieldAlert size={20} />
      <div>
        <strong>
          {raid.target.name} · Impact in {remaining(raid.arrivesAt, now)}
        </strong>
        <small>
          {formatNumber(raid.strength)} incoming strength
          {raid.mine && " · " + formatNumber(Math.floor(raid.defense ?? 0)) + " defense"}
        </small>
        {raid.mine && (
          <small>
            {(raid.defense ?? 0) >= raid.strength
              ? "On course to repel this raid."
              : "Station warships at home or close the rift before impact."}
          </small>
        )}
      </div>
    </div>
  );
}

export function AttackProtection({
  shield,
  now,
}: Pick<ReturnType<typeof useRifts>, "shield" | "now">) {
  if (!shield) return null;
  return (
    <Link
      className="protection-badge"
      to="/wiki/map#attack-protection"
      aria-describedby="shield-rules"
    >
      <strong>
        <ShieldCheck size={18} aria-hidden /> Protected
      </strong>
      <time dateTime={shield}>
        {remaining(shield, now)}
        <span className="sr-only"> of attack protection left</span>
      </time>
      <span className="sr-only" id="shield-rules">
        Blocks probes, player and bot attacks, and wormhole raids until{" "}
        {new Date(shield).toLocaleString()}. Ends if you attack a commander or reinforce an
        offensive siege.
      </span>
    </Link>
  );
}

export function RiftAlerts({ state, now, shield }: ReturnType<typeof useRifts>) {
  const { raids } = useDefense();
  return (
    <>
      {state?.data.map((w) => {
        const raid = w.raids.find((a) => a.mine);
        if (raid && raids.some((r) => r.id === raid.id)) return null;
        const danger = !shield && w.colonies.length > 0;
        if (!raid && !w.joined && !danger) return null;
        return (
          <Link key={w.id} className="rift-alert-link" to={"/wormholes?event=" + w.id}>
            {raid ? (
              <RaidWarning raid={raid} now={now} />
            ) : (
              <div className={w.joined && w.next && !w.next.won ? "raid-alert" : "raid-alert calm"}>
                <Orbit />
                <div>
                  <strong>
                    {w.name} · {Math.floor(w.progress * 100)}% sealed
                  </strong>
                  <small>
                    {w.joined && w.next && !w.next.won
                      ? "Fleet loss expected in " +
                        remaining(new Date(w.next.at).toISOString(), now) +
                        " · Reinforce or recall"
                      : danger
                        ? w.colonies.join(", ") + " in range"
                        : w.closesAt
                          ? "Closure in " + remaining(w.closesAt, now)
                          : "Operation in progress"}
                  </small>
                </div>
              </div>
            )}
            <ArrowRight size={17} />
          </Link>
        );
      })}
    </>
  );
}
