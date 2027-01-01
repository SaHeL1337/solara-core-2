import { ModelImage } from "@/components/game/ModelImage";
import { isNight } from "@/lib/night";
import { SiegeBattery } from "./SiegeBattery";
import { shipArt } from "@/lib/shipArt";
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
  history: { at: string; message: string }[];
  losses: number;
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
  const { user, refreshUser, selectPlanet, selectedPlanet } = useGame();
  const [data, setData] = useState<Details>();
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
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

  const { totalHoldingPopulation: population, minimumPopulation: minimum, nextChange: delta } = data;
  const wormhole = data.type === "wormhole";
  const paused = !wormhole && !data.colonizing && isNight(now);
  const firing = !paused && !data.colonizing && !wormhole && data.damage > 0 && population > 0;
  const leading = user?.id === data.initiatorId;
  const defense = user?.id === data.ownerId;
  const participating = leading || defense || players.some((p) => p.userId === user?.id);
  const attacker = leading ? "You" : data.initiatorName;
  const declining = delta < 0;
  const hasOwner = data.ownerId && data.ownerId !== "SYSTEM";
  const trend = data.colonizing
    ? "Settling"
    : declining
      ? "Attacker retreating"
      : data.failing
        ? "Attack weakening"
        : "Attacker advancing";
  const launch =
    selectedPlanet && selectedPlanet.id !== id ? selectedPlanet : user?.planets.find((p) => p.id !== id);
  const route = "&siege=" + data.id + "&targetX=" + data.x + "&targetY=" + data.y;
  async function withdraw() {
    if (
      !window.confirm(
        leading
          ? "End this siege and send all survivors home? The Colony Ship is already consumed."
          : "Return all your supporting ships home?",
      )
    )
      return;
    setWithdrawing(true);
    try {
      await api.post("/conquest/withdraw/" + id, { siegeId: data!.id });
    } catch {
      setReport("Couldn’t withdraw. Check the latest status.");
    } finally {
      await load();
      setWithdrawing(false);
    }
  }
  return (
    <div className="command conquest">
      <div className="page-title">
        <h1>
          {wormhole ? "Wormhole closure" : data.colonizing ? "Colonization" : "Planetary conquest"}
          <WikiLink topic={wormhole ? "wormholes" : "conquest"} />
        </h1>
        <Link to={"/map?x=" + data.x + "&y=" + data.y}>
          <Crosshair /> [{data.x}, {data.y}] View map
        </Link>
      </div>
      {failed && <p role="alert">Connection lost. Showing the last known position. Retrying…</p>}
      <section className="well" aria-label="Conquest status">
        <div className={!wormhole && !data.colonizing ? "siege-scene siege-brief" : "siege-scene"}>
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
        {!wormhole && !data.colonizing && (
          <SiegeBattery key={data.id} siege={data} now={now} failed={failed} paused={paused} />
        )}
        <div className="siege-meter" data-losing={declining}>
          {paused && <p className="mb-3 text-blue-200">Control and volleys resume at 08:00 UTC. Relief and reinforcements can still land.</p>}
          <div>
            <strong>{data.progress}%</strong> <b>{paused ? "Night pause" : trend}</b>
            <span>
              {Math.floor(data.conquestPoints * 10) / 10} / {data.conquestPointsRequired} pts
            </span>
          </div>
          <div
            className="my-3 h-2.5 rounded overflow-hidden bg-secondary"
            role="progressbar"
            aria-label="Attacker control"
            aria-valuenow={data.progress}
          >
            <div className="h-full bg-primary" style={{ width: data.progress + "%" }} />
          </div>
          <div className="siege-times">
            <div>
              <small>{firing ? "Control after volley" : "Next update"}</small>
              {!firing && <strong>{timeLeft(data.nextTickAt, now)}</strong>}{" "}
              {pending && firing && <b>Updating…</b>}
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
            <strong>
              {population} occupation strength{data.lastStand ? " · Last planet · Double duration" : ""}
            </strong>
            <small>
              {data.colonizing
                ? "One uncontested update establishes the colony."
                : !population
                  ? "Control falls until reinforcements arrive or the siege collapses."
                  : data.damage
                    ? "After next volley · ~" + data.afterVolley + " strength"
                    : "No planetary defense. Below " + minimum + " strength, control falls."}
            </small>
            <small>
              {defense
                ? "Shipyard paused. Break the siege to resume production. Losing this planet destroys every fleet based here."
                : data.failing
                  ? "The siege will collapse without reinforcements. Keep at least 10 strength after defense."
                  : "Only the attacker gains ownership. Surviving fleets return home."}
            </small>
            {report && <p role="status">{report}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {!defense && (
              <Link className="control primary" to={"/fleet?action=HOLD" + route}>
                <Rocket />
                {participating ? "Reinforce" : "Support attacker"}
              </Link>
            )}
            {(!participating || defense) && launch && (
              <Link
                className="control primary"
                onClick={() => {
                  if (defense) selectPlanet(launch.id);
                }}
                to={"/fleet?action=SUPPORT" + route}
              >
                <Shield />
                {defense ? "Break siege" : "Support defender"}
              </Link>
            )}
            {defense && (
              <Link className="control" to="/buildings" onClick={() => selectPlanet(id)}>
                Planetary defense
              </Link>
            )}
            {defense && !launch && <small>Ask another commander to send relief.</small>}
            {participating && !defense && (
              <button className="control" disabled={withdrawing} onClick={withdraw}>
                {leading ? "End siege" : "Withdraw"}
              </button>
            )}
            <button
              className="control"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href);
                  setReport("Help link copied.");
                } catch {
                  setReport(window.location.href);
                }
              }}
            >
              Copy help link
            </button>
          </div>
        </div>
      </section>
      <section className="well siege-fleets">
        <h2>Occupation fleet</h2>
        <small>{data.losses} warships lost · Relief fights only these ships.</small>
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
              <span>{p.totalPopulation} strength</span>
            </summary>
            {p.ships.map((s) => (
              <div key={s.type}>
                <ModelImage src={shipArt(s.type)} alt="" />
                <span>
                  {s.count} × {shipName(s.type)}
                </span>
                <small>{s.population * s.count} strength</small>
              </div>
            ))}
          </details>
        ))}
        <h2 className="mt-4">Siege log</h2>
        {data.history
          .slice()
          .reverse()
          .map((entry, i) => (
            <p key={i} className="py-2 text-sm">
              <time className="mr-3 text-muted-foreground">
                {new Date(entry.at).toLocaleTimeString()}
              </time>
              {entry.message}
            </p>
          ))}
        <small>Started {new Date(data.startedAt).toLocaleString()}</small>
      </section>
    </div>
  );
}
