import { useEffect, useRef, useState, type CSSProperties } from "react";
import { buildingArt, buildingStage } from "@/lib/buildingArt";
import { shipArt } from "@/lib/shipArt";
import { models } from "@/lib/shipModels";
import { timeLeft, type ActiveConquest } from "./conquest";
import "./siegeBattery.css";

type Unit = { type: string; count: number; population: number };
type Siege = ActiveConquest & { fleets: { ships: Unit[] }[] };
const interval = 300000;
// Muzzle centers as percentages of the mirrored building art.
const barrels = [
  [[89, 7]],
  [
    [95, 10],
    [74, 12],
  ],
  [
    [89, 8],
    [75, 7],
    [61, 5],
  ],
  [
    [96, 11],
    [87, 8],
    [77, 6],
    [66, 4],
  ],
];

function formation(fleets: Siege["fleets"]) {
  const totals = new Map<string, Unit>();
  for (const { ships } of fleets)
    for (const ship of ships) {
      if (ship.count <= 0) continue;
      const old = totals.get(ship.type);
      if (old) old.count += ship.count;
      else totals.set(ship.type, { ...ship });
    }
  // Defense targets the lightest hulls first.
  return [...totals.values()].sort(
    (a, b) => a.population - b.population || a.type.localeCompare(b.type),
  );
}

function Hull({ type }: { type: string }) {
  const model = models[type];
  if (!model) return <img className="orbit-hull" src={shipArt(type)} alt="" />;
  const id = "siege-" + type;
  return (
    <svg className="orbit-hull" viewBox="0 0 250 250" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d={model.outline} clipRule="evenodd" />
        </clipPath>
        <linearGradient id={id + "-jet"}>
          <stop stopColor="#fffce1" />
          <stop offset=".23" stopColor="#ffae4d" />
          <stop offset="1" stopColor="#ff6322" stopOpacity="0" />
        </linearGradient>
      </defs>
      {model.engines.map(([x, y]) => (
        <g key={x + "-" + y} transform={`translate(${x} ${y}) rotate(-34)`}>
          <path d="M-5 -9 Q34 -5 85 0 Q34 5 -5 9Z" fill={`url(#${id}-jet)`} />
        </g>
      ))}
      <image href={shipArt(type)} width="250" height="250" clipPath={`url(#${id})`} />
    </svg>
  );
}

type Shot = { x: number; y: number; tx: number; ty: number };
function Salvo({ shots }: { shots: Shot[] }) {
  return (
    <div aria-hidden="true" className="salvo">
      {shots.map(({ x, y, tx, ty }, i) => (
        <div key={i} style={{ "--delay": i * 145 + "ms" } as CSSProperties}>
          <i className="battery-flash" style={{ left: x, top: y }} />
          <svg className="battery-path">
            <path
              pathLength="1"
              d={`M${x} ${y} Q${x + Math.min((tx - x) * 0.48, y)} ${Math.max(4, y - Math.min((tx - x) * 0.36, y * 0.78))} ${tx} ${ty}`}
            />
          </svg>
          <i className="battery-impact" style={{ left: tx, top: ty }} />
          {Array.from({ length: 9 }, (_, n) => (
            <i
              key={n}
              className="battery-spark"
              style={{ left: tx, top: ty, transform: `rotate(${n * 40 + i * 18}deg)` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SiegeBattery({ siege, now, failed }: { siege: Siege; now: number; failed: boolean }) {
  const ships = formation(siege.fleets);
  const level = siege.defenseLevel;
  const stage = buildingStage(level);
  const deadline = Date.parse(siege.nextTickAt);
  const charge = Math.min(100, Math.max(0, 100 * (1 - (deadline - now) / interval)));
  const [shots, setShots] = useState<Shot[]>([]);
  const scene = useRef<HTMLDivElement>(null);
  const lastDeadline = useRef(deadline);
  const aim = useRef<Shot[]>([]);
  useEffect(() => {
    // Use the previous formation so the last ship can vanish on the same
    // server update as the impact. Never replay a volley after a long absence.
    const previous = lastDeadline.current;
    lastDeadline.current = deadline;
    if (
      deadline > previous &&
      Math.abs(now - previous) < 20000 &&
      !failed &&
      !document.hidden &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      aim.current.length
    ) {
      setShots(aim.current);
    }
    aim.current = [];
    if (!stage || !ships.length) return;
    const root = scene.current;
    const gun = root?.querySelector(".battery-gun")?.getBoundingClientRect();
    const target = root?.querySelector(".orbit-hull")?.getBoundingClientRect();
    if (!root || !gun || !target) return;
    const box = root.getBoundingClientRect();
    const tx = target.left + target.width / 2 - box.left,
      ty = target.top + target.height / 2 - box.top;
    aim.current = barrels[stage - 1].map(([u, v]) => {
      const x = gun.left + (gun.width * u) / 100 - box.left,
        y = gun.top + (gun.height * v) / 100 - box.top;
      return { x, y, tx, ty };
    });
  }, [deadline, stage, now, failed, siege]);
  useEffect(() => {
    if (!shots.length) return;
    const timer = setTimeout(() => setShots([]), 1700);
    return () => clearTimeout(timer);
  }, [shots]);
  const armed = level > 0 && ships.length > 0;
  return (
    <div className="battery">
      <div ref={scene} className="battery-scene" data-size={Math.min(ships.length, 5)}>
        <div
          className="battery-ground"
          style={{
            backgroundImage: `url(/scenes/terrain/${(siege.planetType ?? "BANDED").toLowerCase()}.webp)`,
          }}
        />
        {level > 0 && (
          <div className="battery-gun">
            <img
              src={buildingArt("PLANETARY_DEFENSE", level)}
              alt={"Planetary Defense level " + level}
            />
            {armed &&
              barrels[stage - 1].map(([x, y]) => (
                <i key={x} style={{ left: x + "%", top: y + "%", opacity: charge / 100 }} />
              ))}
          </div>
        )}
        <div className="orbit-squad" aria-label="Occupying ships">
          {ships.map((s) => (
            <div key={s.type} className="orbit-unit">
              <Hull type={s.type} />
              <div>
                <span>{s.type.toLowerCase().replaceAll("_", " ")}</span>{" "}
                <b>{s.count.toLocaleString()}</b>
              </div>
            </div>
          ))}
          {!ships.length && <strong>No warships in orbit</strong>}
        </div>
        {shots.length > 0 && <Salvo shots={shots} />}
      </div>
      {level > 0 && (
        <div className="battery-readout">
          <div>
            <strong>Planetary defense · Lv {level}</strong>
            <small>{siege.damage} per volley{siege.defenseCarry > 0 && " · +" + siege.defenseCarry + " carried"}</small>
          </div>
          <div>
            <div className="battery-label">
              <b>
                {shots.length
                  ? "Firing"
                  : !armed
                    ? "Standby"
                    : failed
                      ? "Signal lost"
                      : charge === 100
                        ? "Charged"
                        : "Charging"}
              </b>
              {armed && !failed && (
                <span>
                  {charge === 100
                    ? "Awaiting update"
                    : "Next volley in " + timeLeft(siege.nextTickAt, now)}
                </span>
              )}
            </div>
            <div
              className="battery-gauge"
              data-reset={shots.length > 0}
              role="progressbar"
              aria-label="Defense charge"
              aria-valuenow={armed ? Math.floor(charge) : 0}
            >
              <div style={{ width: (armed ? charge : 0) + "%" }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
