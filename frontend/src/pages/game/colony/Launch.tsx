import { useEffect, useRef, useState } from "react";
import { shipArt } from "@/lib/shipArt";
import type { Departure } from "@/lib/shipProduction";
import type { Plot } from "./terrain";
import "./launch.css";

import { models } from "@/lib/shipModels";

function Hull({ type, shadow = false }: { type: string; shadow?: boolean }) {
  const model = models[type];
  const size = model.width / 250;
  return (
    <g transform={`scale(${size}) translate(-125 -125)`}>
      {shadow ? (
        <path d={model.outline} fill="#100f1a" fillRule="evenodd" />
      ) : (
        <>
          <g className="launch-jets">
            {model.engines.map(([x, y]) => (
              <g key={x + "-" + y} transform={`translate(${x} ${y}) rotate(-34)`}>
                <path d="M-5 -12Q48 -8 112 0Q48 8 -5 12Z" fill="url(#jet-tail)" />
                <path d="M0 -7L58 0 0 7Z" fill="url(#jet-core)" />
              </g>
            ))}
          </g>
          <image href={shipArt(type)} width="250" height="250" clipPath={`url(#hull-${type})`} />
        </>
      )}
    </g>
  );
}

// Consume a confirmed group once. Stagger ships finished in the same worker
// tick and never relaunch the last group after a pause or colony collapse.
export function Launches({ yard, departures }: { yard: Plot; departures: Departure[] }) {
  const [flying, setFlying] = useState<(Departure & { delay: number })[]>([]);
  const last = useRef(departures);
  useEffect(() => {
    if (last.current === departures) return;
    last.current = departures;
    const launches = departures.filter((d) => models[d.type]).map((d, i) => ({ ...d, delay: i * 1.35 }));
    setFlying((f) => [...f, ...launches]);
  }, [departures]);
  return (
    <g className="colony-sky" transform={`translate(${yard.x} ${yard.y - yard.size * 0.26})`}>
      <defs>
        <linearGradient id="jet-tail">
          <stop stopColor="#fff7a6" />
          <stop offset=".38" stopColor="#ff9619" stopOpacity=".93" />
          <stop offset="1" stopColor="#fc590b" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="jet-core">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#fffbc5" stopOpacity=".1" />
        </linearGradient>
        {Array.from(new Set(flying.map((d) => d.type)), (type) => (
          <clipPath id={"hull-" + type} key={type}>
            <path d={models[type].outline} clipRule="evenodd" />
          </clipPath>
        ))}
      </defs>
      {flying.map(({ id, type, delay }) => (
        <g key={id} data-launch={type} style={{ animationDelay: delay + "s" }}>
          <g className="launch-shadow">
            <Hull type={type} shadow />
          </g>
          <g
            className="launch-ascent"
            onAnimationEnd={(e) => {
              if (e.currentTarget === e.target) setFlying((list) => list.filter((f) => f.id !== id));
            }}
          >
            <Hull type={type} />
          </g>
        </g>
      ))}
    </g>
  );
}
