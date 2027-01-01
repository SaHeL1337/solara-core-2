import { useEffect, useRef, useState } from "react";
import { launchWidth, shipArt } from "@/lib/shipArt";
import type { Departure } from "@/lib/shipProduction";
import type { Plot } from "./terrain";
import "./launch.css";

// Consume a confirmed group once. Stagger ships finished in the same worker
// tick and never relaunch the last group after a pause or colony collapse.
export function Launches({ yard, departures }: { yard: Plot; departures: Departure[] }) {
  const [flying, setFlying] = useState<(Departure & { delay: number })[]>([]);
  const last = useRef(departures);
  useEffect(() => {
    if (last.current === departures) return;
    last.current = departures;
    const launches = departures
      .filter((d) => launchWidth[d.type])
      .map((d, i) => ({ ...d, delay: i * 1.35 }));
    setFlying((f) => [...f, ...launches]);
  }, [departures]);
  return (
    <g className="colony-sky" transform={`translate(${yard.x} ${yard.y - yard.size * 0.26})`}>
      <defs>
        <filter id="launch-shadow">
          <feColorMatrix values="0 0 0 0 .065 0 0 0 0 .045 0 0 0 0 .11 0 0 0 1 0" />
        </filter>
      </defs>
      {flying.map(({ id, type, delay }) => {
        const size = launchWidth[type];
        const hull = (
          <image
            href={shipArt(type, true)}
            x={-size / 2}
            y={-size / 2}
            width={size}
            height={size}
          />
        );
        return (
          <g key={id} data-launch={type} style={{ animationDelay: delay + "s" }}>
            <g className="launch-shadow" filter="url(#launch-shadow)">
              {hull}
            </g>
            <g
              className="launch-ascent"
              onAnimationEnd={(e) => {
                if (e.currentTarget === e.target)
                  setFlying((list) => list.filter((f) => f.id !== id));
              }}
            >
              {hull}
            </g>
          </g>
        );
      })}
    </g>
  );
}
