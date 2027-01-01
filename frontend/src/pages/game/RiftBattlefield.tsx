import { useEffect, useRef, useState } from "react";
import { ChevronDown, RotateCcw, Swords } from "lucide-react";
import { Link } from "react-router-dom";
import { useMotionAllowed } from "@/components/game/ModelImage";
import { shipArt } from "@/lib/shipArt";
import { formatNumber as fmt } from "@/lib/utils";
import api from "@/lib/api";
import { remaining, type Rift, type RiftBattle, type Squadron } from "./RiftStatus";
import { roster } from "./RiftPlan";

const sum = (s: Squadron) => Object.values(s).reduce((a, b) => a + b, 0);
const percent = (n: number) => Math.round(n * 100) + "%";
const outcome = (b: RiftBattle) =>
  b.draw
    ? "Mutual destruction"
    : b.won
      ? b.assault
        ? "Garrison cleared"
        : "Wave repelled"
      : b.assault
        ? "Assault failed"
        : "Rift overrun";
const lost = (b: RiftBattle) => sum(b.allies) - sum(b.left);

function slot(n: number, i: number, enemy: boolean) {
  const pos = i % n;
  return [
    enemy ? 606 + (pos % 2) * 33 : 195 + ((pos * 97) % 245),
    n === 1 ? 101 : 59 + (82 * pos) / (n - 1),
  ];
}

function Formation({
  fleet,
  after,
  enemy,
  moving,
}: {
  fleet: Squadron;
  after?: Squadron;
  enemy: boolean;
  moving: boolean;
}) {
  const types = Object.keys(fleet);
  return (
    <>
      {types.map((type, i) => {
        const [x, y] = slot(types.length, i, enemy);
        const size = type === "FIGHTER" || type === "SENTINEL" ? 94 : 124;
        // The lead hull represents its squadron. Wingmen peel away when it takes losses.
        const extra = Math.min(types.length > 3 ? 0 : 2, fleet[type] - 1);
        return (
          <g key={type} transform={`translate(${x} ${y})`}>
            <g className={enemy ? "rb-hostile" : "rb-friendly"}>
              {Array.from({ length: extra + 1 }, (_, j) => extra - j).map((j) => (
                <g
                  key={j}
                  transform={`translate(${(enemy ? 1 : -1) * j * 62} ${j === 1 ? 23 : j === 2 ? -20 : 0}) scale(${enemy ? 1 : -1} 1)`}
                >
                  <g className={after && (after[type] ?? 0) <= j ? "rb-lost" : ""}>
                    <image
                      href={shipArt(type, moving)}
                      width={size}
                      height={size}
                      x={-size / 2}
                      y={-size / 2}
                      transform={`rotate(35) scale(${j ? 0.62 : 1})`}
                    />
                    {after && (after[type] ?? 0) <= j && (
                      <circle className="rb-hit" r="44" fill="#ffcc72" />
                    )}
                  </g>
                </g>
              ))}
            </g>
          </g>
        );
      })}
    </>
  );
}

function Scene({
  allies,
  enemy,
  battle,
}: {
  allies: Squadron;
  enemy: Squadron;
  battle?: RiftBattle;
}) {
  const moving = useMotionAllowed();
  return (
    <div className="rb-space" data-playing={!!battle} aria-hidden>
      <img className="rb-gate" alt="" src="/assets/map/wormhole.svg" />
      <svg viewBox="0 0 820 200">
        <Formation fleet={allies} after={battle?.left} enemy={false} moving={moving} />
        <Formation fleet={enemy} after={battle?.remaining} enemy moving={moving} />
        {battle &&
          [1, -1, 1, -1, 1, 1, -1, 1].map((side, i) => {
            const a = slot(Object.keys(allies).length, i, false);
            const e = slot(Object.keys(enemy).length, i, true);
            return (
              <path
                className="rb-beam"
                key={i}
                pathLength={100}
                d={`M${side > 0 ? a : e} L${side > 0 ? e : a}`}
                stroke={side > 0 ? "#8fffff" : "#ff8b67"}
                style={{ animationDelay: 0.85 + 0.22 * i + "s" }}
              />
            );
          })}
      </svg>
    </div>
  );
}

function Manifest({ name, ships, after }: { name: string; ships: Squadron; after?: Squadron }) {
  return (
    <div className="rb-manifest">
      <strong>{name}</strong>
      {!sum(ships) && <small>Awaiting ships</small>}
      {Object.entries(ships).map(([type, n]) => (
        <div key={type}>
          <img src={shipArt(type)} alt="" />
          {type[0] + type.slice(1).toLowerCase()}
          <b>
            {fmt(n)}
            {after && (
              <span className={n !== (after[type] ?? 0) ? "warn" : ""}>
                {" "}
                → {fmt(after[type] ?? 0)}
              </span>
            )}
          </b>
        </div>
      ))}
    </div>
  );
}

function Theatre({ w, battles }: { w?: Rift; battles: RiftBattle[] }) {
  const [picked, select] = useState<RiftBattle>();
  const [run, play] = useState(0);
  const recent = battles[battles.length - 1];
  const last = useRef(recent?.at);
  const moving = useMotionAllowed();
  const linked = !!w;
  const live = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!recent || recent.at === last.current) return;
    last.current = recent.at;
    if (!moving || document.hidden || !live.current || picked) return;
    const rect = live.current.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) {
      select(recent);
      play((n) => n + 1);
    }
  }, [recent, moving, picked]);
  useEffect(() => {
    if (!linked || !picked || !run) return;
    const timer = setTimeout(() => select(undefined), 6200);
    return () => clearTimeout(timer);
  }, [run, picked, linked]);
  const replay = picked ?? (!w ? recent : undefined);
  const pending = w?.waves.find((wave) => wave.mark > w.progress + 1e-10);
  const enemy =
    replay?.enemy ?? (w && sum(w.garrison) ? w.garrison : (w?.next?.enemy ?? pending?.enemy ?? {}));
  const allies = replay?.allies ?? w?.allies ?? {};
  return (
    <div className="rb" ref={live}>
      <Scene
        key={run + "-" + (replay?.at ?? "now")}
        allies={allies}
        enemy={enemy}
        battle={replay}
      />
      {replay && (
        <div className="rb-result" role="status">
          <b>
            {outcome(replay)} · {fmt(lost(replay))} allied {lost(replay) === 1 ? "ship" : "ships"}{" "}
            lost
          </b>
          {w && <button onClick={() => select(undefined)}>Back to live</button>}
        </div>
      )}
      <div className="rb-sides">
        <Manifest name="Allied fleet" ships={allies} after={replay?.left} />
        <Manifest
          name={
            replay?.assault || (!replay && w && sum(w.garrison)) ? "Enemy garrison" : "Invaders"
          }
          ships={enemy}
          after={replay?.remaining}
        />
      </div>
      {w && w.waves.length > 0 && (
        <details>
          <summary>
            Counterattack schedule · Level {w.threatLevel}
            <ChevronDown />
          </summary>
          {w.waves.map(({ mark, enemy }) => (
            <div className="rb-row" key={mark}>
              <b>{percent(mark)}</b>
              <span>{roster(enemy)}</span>
              <small>{mark <= w.progress ? "Passed" : mark === pending?.mark ? "Next" : ""}</small>
            </div>
          ))}
          <small>
            Threat increases change the remaining waves. Sealing effort · {fmt(w.effort)}{" "}
            strength-minutes.
          </small>
        </details>
      )}
      {!!battles.length && (
        <details open={!w}>
          <summary>
            Battle log · {battles.length}
            <ChevronDown />
          </summary>
          {[...battles].reverse().map((b, i) => (
            <div className="rb-row" key={i}>
              <span>
                <b>{outcome(b)}</b> · {percent(b.mark)}
                <small>
                  {new Date(b.at).toLocaleString()} · Level {b.level}
                </small>
                <small>
                  Allies lost {lost(b)} · Invaders lost {sum(b.enemy) - sum(b.remaining)}
                </small>
              </span>
              <button
                onClick={() => {
                  select(b);
                  play((n) => n + 1);
                  live.current?.scrollIntoView({ block: "start" });
                }}
              >
                <RotateCcw size={15} />
                {moving ? "Replay" : "Report"}
              </button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

export function Battlefield({ w, now, expanded }: { w: Rift; now: number; expanded: boolean }) {
  const [show, toggle] = useState<boolean>();
  const opened = show ?? expanded;
  const block = sum(w.garrison) > 0;
  const upcoming = w.next ?? w.waves.find((wave) => wave.mark > w.progress + 1e-10);
  const next = w.next;
  const danger = next && !next.won;
  return (
    <>
      <div className="rb-track">
        <progress aria-label="Closure progress" value={w.progress} max={1} />
        {w.waves.map((wave) => (
          <i
            data-passed={wave.mark <= w.progress}
            key={wave.mark}
            style={{ left: percent(wave.mark) }}
          />
        ))}
      </div>
      {!w.legacy && (
        <div className="rb-frame">
          <button className="rb-title" aria-expanded={opened} onClick={() => toggle(!opened)}>
            <Swords size={19} />
            <span>
              <b className={block || danger ? "warn" : ""}>
                {block
                  ? "Sealing halted · Enemy garrison"
                  : upcoming
                    ? "Counterattack at " + percent(upcoming.mark)
                    : "Perimeter clear"}
              </b>
              <small>
                {block
                  ? roster(w.garrison)
                  : upcoming
                    ? roster(upcoming.enemy)
                    : "No further waves at this level"}
              </small>
            </span>
            {next && (
              <span className="rb-eta">
                <b>{remaining(new Date(next.at).toISOString(), now)}</b>
                <small className={danger ? "warn" : "text-chart-4"}>
                  {next.level !== w.threatLevel ? "Level " + next.level + " · " : ""}
                  {danger
                    ? "Fleet loss expected"
                    : lost(next)
                      ? fmt(lost(next)) + (lost(next) === 1 ? " ship" : " ships") + " at risk"
                      : "No losses expected"}
                </small>
              </span>
            )}
            <ChevronDown size={17} />
          </button>
          {opened && <Theatre w={w} battles={w.battles} />}
        </div>
      )}
    </>
  );
}

type Past = {
  battles: RiftBattle[];
  seal: number;
  signature: number;
  closedAt: string;
  spaceObject: { name: string; x: number; y: number };
};
export function Archive({ id }: { id: string }) {
  const [record, set] = useState<Past | null>();
  useEffect(() => {
    const request = new AbortController();
    api
      .get("/map/wormholes/" + encodeURIComponent(id) + "/history", { signal: request.signal })
      .then(({ data }) => set(data.record))
      .catch(() => {
        if (!request.signal.aborted) set(null);
      });
    return () => request.abort();
  }, [id]);
  if (!record)
    return (
      <p>{record === null ? "This operation is no longer available." : "Retrieving battle log…"}</p>
    );
  return (
    <article className="well operation">
      <div className="rift-body">
        <div className="rift-progress">
          <b>
            {record.spaceObject.name} ·{" "}
            {record.seal >= 1 ? "Sealed" : record.signature < 0 ? "Ended" : "Expired"}
          </b>
          <Link to={"/map?x=" + record.spaceObject.x + "&y=" + record.spaceObject.y}>
            [{record.spaceObject.x}, {record.spaceObject.y}]
          </Link>
        </div>
        <small>{new Date(record.closedAt).toLocaleString()}</small>
        {record.battles.length > 0 && <Theatre battles={record.battles} />}
      </div>
    </article>
  );
}
