import {shipArt} from "@/lib/shipArt";
import WikiLink from "@/wiki/WikiLink";
import { planetImage } from "@/lib/planets";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import { Crosshair, ChevronDown, Shield, Rocket } from "lucide-react";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { type ActiveConquest, conquestRole, outcome, timeLeft } from "./conquest";
import "./conquest.css";

type Ship = { type: string; count: number; population: number };
type Fleet = { userId: string; displayName: string; ships: Ship[]; totalPopulation: number };
interface Details extends ActiveConquest {
  conquestPoints: number;
  conquestPointsRequired: number;
  startedAt: string;
  fleets: Fleet[];
  threatLevel?: number;
  defense?: { level: number; cooldownRemainingSeconds: number; damagePerShot: number };
}

function groupFleets(fleets: Fleet[]) {
  const players = new Map<string, Fleet>();
  for (const fleet of fleets) {
    const group = players.get(fleet.userId) ?? { ...fleet, ships: [], totalPopulation: 0 };
    group.totalPopulation += fleet.totalPopulation;
    for (const ship of fleet.ships) {
      if (!ship.count) continue;
      const entry = group.ships.find((s) => s.type === ship.type);
      if (entry) entry.count += ship.count;
      else group.ships.push({ ...ship });
    }
    players.set(fleet.userId, group);
  }
  return [...players.values()].sort((a, b) => b.totalPopulation - a.totalPopulation);
}

const points = (n: number) => Number(n.toFixed(1));
const shipName = (type: string) => type.toLowerCase().replaceAll("_", " ");

export default function ConquestOverview() {
  const { spaceObjectId } = useParams();
  return <Siege key={spaceObjectId} id={spaceObjectId!} />;
}

function Siege({ id }: { id: string }) {
  const { user, refreshUser, selectPlanet } = useGame();
  const [data, setData] = useState<Details>();
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [firing, setFiring] = useState(false);
  const [report, setReport] = useState("");
  const [now, setNow] = useState(Date.now);
  const offset = useRef(0);
  const request = useRef<AbortController>();
  const refresh = useRef(refreshUser);
  refresh.current = refreshUser;
  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const res = await api.get("/conquest/status/" + id, {
        signal: controller.signal,
        validateStatus: (status) => status === 200 || status === 404,
      });
      if (controller.signal.aborted) return;
      if (res.status === 404) {
        setEnded(true);
        void refresh.current();
        return;
      }
      const snapshot: Details = res.data.data;
      offset.current = Date.parse(snapshot.serverTime) - Date.now();
      setNow(Date.parse(snapshot.serverTime));
      setData(snapshot);
      setFailed(false);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    }
  }, [id]);

  useEffect(() => {
    if (ended) return;
    void load();
    const clock = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => {
      clearInterval(clock);
      request.current?.abort();
    };
  }, [load, ended]);
  const pending = !!data && Date.parse(data.nextTickAt) <= now;
  useEffect(() => {
    if (ended) return;
    const poll = setInterval(load, pending ? 3000 : 10000);
    return () => clearInterval(poll);
  }, [load, ended, pending]);

  const players = useMemo(() => groupFleets(data?.fleets ?? []), [data]);
  if (ended)
    return (
      <div className="command conquest">
        <h1>Conquest ended</h1>
        <p>{data?.name ?? "This location"} is no longer under siege.</p>
        <div className="tools">
          <Link to="/messages" className="control primary">
            View reports
          </Link>
          <Link to={data ? "/map?x=" + data.x + "&y=" + data.y : "/map"}>View map</Link>
        </div>
      </div>
    );
  if (!data)
    return (
      <div className="command conquest">
        {failed ? (
          <button className="control" onClick={load}>
            Couldn’t load conquest · Retry
          </button>
        ) : (
          "Loading conquest…"
        )}
      </div>
    );

  const {
    defense,
    totalHoldingPopulation: population,
    minimumPopulation: minimum,
    nextChange: delta,
  } = data;
  const wormhole = data.type === "wormhole";
  const leading = user?.id === data.initiatorId;
  const participating = leading || defense || players.some((p) => p.userId === user?.id);
  const attacker = leading ? "You" : data.initiatorName;
  const declining = delta < 0;
  const cooldown = defense ? Date.parse(data.serverTime) + defense.cooldownRemainingSeconds * 1000 : 0;
  const hostiles = players.filter((p) => p.userId !== user?.id).flatMap((p) => p.ships);
  const canHit = defense && hostiles.some((ship) => (ship.population || 1) <= defense.damagePerShot);
  const hasOwner = data.ownerId && data.ownerId !== "SYSTEM";
  const trend = defense
    ? declining
      ? "Attack weakening"
      : "Attack advancing"
    : declining
      ? "Losing ground"
      : "Advancing";
  const instruction = declining
    ? (defense ? "Attackers need " : "Send ") +
      (minimum - population) +
      " more population to resume progress."
    : defense
      ? "Cut orbital population below " + minimum + " to reverse the attack."
      : "Keep at least " + minimum + " population in orbit. More population speeds up progress.";

  async function fire() {
    setFiring(true);
    try {
      const res = await api.post("/conquest/defend/" + id);
      const destroyed: Ship[] = res.data.data.shipsDestroyed;
      setReport(
        destroyed.length
          ? "Destroyed " + destroyed.map((s) => s.count + " × " + shipName(s.type)).join(", ")
          : "No ships destroyed.",
      );
    } catch {
      // The API interceptor displays the failure. Refresh any changed targets or cooldown.
      setReport("");
    } finally {
      await load();
      setFiring(false);
    }
  }

  return (
    <div className="command conquest">
      <div className="page-title">
        <h1>{wormhole ? "Wormhole closure" : "Planetary conquest"}<WikiLink topic={wormhole?"wormholes":"conquest"}/></h1>
        <Link to={"/map?x=" + data.x + "&y=" + data.y}>
          <Crosshair /> [{data.x}, {data.y}] View map
        </Link>
      </div>
      {failed && <p role="alert">Connection lost. Showing the last known position. Retrying…</p>}
      <section className="well" aria-label="Conquest status">
        <div className="siege-scene">
          <img src={wormhole ? "/assets/map/wormhole.svg" : planetImage(data.planetType)} alt="" />
          <div>
            <strong>{participating ? conquestRole(data, user?.id) : "Observing"}</strong>
            <h2>{data.name}</h2>
            <p>
              {attacker} {leading ? "are" : "is"}{" "}
              {wormhole
                ? "closing the wormhole · Threat level " + data.threatLevel
                : defense
                  ? "attacking your colony"
                  : hasOwner
                    ? "attacking " + (data.ownerName || "another commander") + "’s colony"
                    : "claiming an unowned planet"}
              .
            </p>
          </div>
        </div>
        <div className="siege-meter" data-losing={declining}>
          <div>
            <strong>{data.progress}%</strong> <b>{trend}</b>
            <span>
              {Math.floor(data.conquestPoints * 10) / 10} / {data.conquestPointsRequired} pts
            </span>
          </div>
          <progress aria-label="Conquest progress" max="100" value={data.progress} />
          <div className="siege-times">
            <div>
              <small>Next update</small>
              <strong>{timeLeft(data.nextTickAt, now)}</strong>{" "}
              {!pending && (
                <b>
                  {delta > 0 ? "+" : "−"}
                  {points(Math.abs(delta))} pts
                </b>
              )}
            </div>
            <div>
              <small>Estimated {outcome(data, wormhole).toLowerCase()}</small>
              <strong>{timeLeft(data.resolutionAt, now)}</strong>
            </div>
          </div>
        </div>
        <div className="siege-action">
          <div>
            <strong>{population} population in orbit</strong>
            <small>{instruction}</small>
            {defense && (
              <small>
                {defense.level
                  ? "Planetary defense " +
                    defense.level +
                    " · " +
                    defense.damagePerShot +
                    " damage per shot"
                  : "Build planetary defense to fire on hostile ships."}
              </small>
            )}
            {report && <p role="status">{report}</p>}
          </div>
          {defense ? (
            defense.level ? (
              <button
                className="control primary"
                disabled={!canHit || firing || now < cooldown || failed}
                onClick={fire}
              >
                <Shield />
                {firing
                  ? "Firing…"
                  : now < cooldown
                    ? "Ready in " + timeLeft(new Date(cooldown).toISOString(), now)
                    : canHit
                      ? "Fire defenses"
                      : hostiles.length
                        ? "Insufficient damage"
                        : "No hostile ships"}
              </button>
            ) : (
              <Link className="control" to="/buildings" onClick={() => selectPlanet(id)}>
                View buildings
              </Link>
            )
          ) : (
            <Link
              className="control primary"
              to={"/fleet?action=HOLD&targetX=" + data.x + "&targetY=" + data.y}
            >
              <Rocket />
              {leading ? "Send reinforcements" : "Support " + attacker}
            </Link>
          )}
        </div>
      </section>
      <section className="well siege-fleets">
        <h2>Fleets in orbit</h2>
        <small>
          {wormhole ? (
            "All holding fleets contribute to closure."
          ) : (
            <>
              All holding fleets help {leading ? "you" : attacker}
              {hasOwner && ", including the planet owner’s ships"}.
            </>
          )}
        </small>
        {players.length === 0 && <p>No ships in orbit.</p>}
        {players.map((p) => (
          <details key={p.userId}>
            <summary>
              <ChevronDown />
              <strong>{p.userId === user?.id ? "You" : p.displayName}</strong>
              <small>
                {p.userId === data.initiatorId
                  ? "Leader"
                  : p.userId === data.ownerId
                    ? "Owner"
                    : "Support"}
              </small>
              <span>{p.totalPopulation} pop.</span>
            </summary>
            {p.ships.map((s) => (
              <div key={s.type}>
                <img src={shipArt(s.type)} alt="" />
                <span>
                  {s.count} × {shipName(s.type)}
                </span>
                <small>{s.population * s.count} pop.</small>
              </div>
            ))}
          </details>
        ))}
        <small>Started {new Date(data.startedAt).toLocaleString()}</small>
      </section>
    </div>
  );
}
