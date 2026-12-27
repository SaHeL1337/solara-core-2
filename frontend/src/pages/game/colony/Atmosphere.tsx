import type { PlanetType } from "@/lib/planets";
import { randomStream } from "./terrain";

// Slow, asynchronous paths keep the weather from pulsing in unison.
export function Weather({ world }: { world: PlanetType }) {
  const rand = randomStream("sky" + world);
  if (world === "VERDANT" || world === "OCEAN") {
    return (
      <g>
        <animateMotion
          dur="51s"
          begin="-9s"
          repeatCount="indefinite"
          path="M-120 95 Q215 -23 475 53 T1050 5"
        />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <g
            key={i}
            transform={`translate(${-i * 9} ${(i % 2 ? 1 : -1) * i * 3}) scale(${0.6 + rand() * 0.45})`}
          >
            <path
              d="M-5 -3Q-2 -3 0 0Q2 -3 5 -3"
              stroke={world === "OCEAN" ? "#faf3dd" : "#1c221f"}
              strokeWidth="1.25"
              fill="none"
            >
              <animate
                attributeName="d"
                values="M-5 -3Q-2 -3 0 0Q2 -3 5 -3;M-5 2Q-2 -1 0 0Q2 -1 5 2;M-5 -3Q-2 -3 0 0Q2 -3 5 -3"
                dur={1.5 + rand() + "s"}
                repeatCount="indefinite"
              />
            </path>
          </g>
        ))}
      </g>
    );
  }

  const snow = world === "ICE",
    ash = world === "VOLCANIC",
    dust = world === "BANDED";
  const tint = snow ? "#faffff" : ash ? "#ff9441" : dust ? "#ffdca2" : "#fec3ff";
  const count = snow ? 56 : dust ? 9 : 28;
  return (
    <g>
      <defs>
        <radialGradient id="drift">
          <stop stopColor={tint} />
          <stop offset="1" stopColor={tint} stopOpacity="0" />
        </radialGradient>
      </defs>
      {Array.from({ length: count }, (_, i) => {
        const x = ash ? (i % 2 ? rand() * 145 : 680 + rand() * 120) : rand() * 860 - 80;
        const y = rand() * 300;
        const time = 6 + rand() * 11;
        const r = rand() * 0.9 + 0.35;
        const start = -time * rand() + "s";
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <g>
              <animateMotion
                path={
                  snow
                    ? "M0 -90 q10 45 37 90 T87 180"
                    : dust
                      ? "M-120 0 q90 10 227 -12"
                      : "M0 80 q26 -34 22 -83 t26 -103"
                }
                dur={time + "s"}
                begin={start}
                repeatCount="indefinite"
              />
              <animate
                attributeName="opacity"
                values={dust ? "0;.2;0" : "0;.45;.95;.5;0"}
                dur={time + "s"}
                begin={start}
                repeatCount="indefinite"
              />
              <ellipse
                rx={dust ? 70 : r * 3.5}
                ry={dust ? 8 : r * 3.5}
                fill="url(#drift)"
                opacity={dust ? 1 : 0.5}
              />
              {!dust && <circle r={r} fill={tint} />}
            </g>
          </g>
        );
      })}
    </g>
  );
}
