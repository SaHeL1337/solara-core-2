import type { Route } from "./terrain";

const ore = {
  titanium: { light: "#fff3d4", body: "#a1b9c9", shadow: "#586576" },
  silicate: { light: "#dffffd", body: "#56d3e2", shadow: "#237da7" },
};

function Convoy({ route, moving }: { route: Route; moving: boolean }) {
  const { d, cargo, length, stage = 1 } = route;
  if (!cargo || cargo === "isotope") return null;
  const pigment = ore[cargo];
  const crystal = cargo === "silicate";
  const holds = Math.min(3, stage);
  const speed = stage === 4 ? 30 : 23;
  const travel = length / speed;
  const spacing = 12.4 / speed;
  // Both ends have enough time to take the entire train off the line before
  // the engine leads it back. The cargo vanishes only inside the warehouse.
  const period = 2 * (travel + holds * spacing + 1);
  const stop = travel / period;
  return (
    <g data-supply={cargo} data-holds={holds}>
      {moving &&
        Array.from({ length: holds + 1 }, (_, i) => {
          const cycle = {
            begin: i * spacing - (travel + holds * spacing) * 0.5 + "s",
            dur: period + "s",
            repeatCount: "indefinite",
          };
          const timing = {
            ...cycle,
            path: d,
            keyTimes: `0;${stop};0.5;${0.5 + stop};1`,
            keyPoints: "0;1;1;0;0",
            calcMode: "linear",
          };
          return (
            <g key={i}>
              <g>
                <animateMotion {...timing} rotate="auto" />
                <animate
                  {...cycle}
                  attributeName="opacity"
                  values="1;0;1;0;0"
                  keyTimes={timing.keyTimes}
                  calcMode="discrete"
                />
                <ellipse cx="1" cy="2" rx="6.8" ry="3" fill="#190c1099" />
                <rect width="12" height="6" x="-6" y="-3" fill="#261d18" rx="1.25" />
                <rect
                  width="10"
                  height="4.3"
                  x="-5"
                  y="-2.15"
                  rx=".8"
                  fill={i ? "#873c24" : "#eda63e"}
                  stroke="#e8b966"
                  strokeWidth=".6"
                />
                <path d="M-5 2L5 2" stroke="#573e2f" strokeWidth=".98" />
                <path d="M-4 2h2m4 0h2" stroke="#e5b474" strokeWidth=".7" />
                {i > 0 && (
                  <rect
                    x="-4"
                    y="-1.45"
                    width="8"
                    height="2.9"
                    rx=".7"
                    fill="#35292b"
                    stroke="#af7348"
                    strokeWidth=".45"
                  />
                )}
                {!i && (
                  <g>
                    <animateTransform
                      {...cycle}
                      attributeName="transform"
                      type="rotate"
                      values="0;180;180"
                      keyTimes="0;.5;1"
                      calcMode="discrete"
                    />
                    <path d="M-4 -1.5h3m-3 1.3h3m-3 1.3h3" stroke="#542f17" strokeWidth=".8" />
                    <rect x="1" y="-2" width="2.5" height="4" fill="#214457" />
                    <path d="M5 -1.7L13 -4V4L5 1.7Z" fill="url(#headlight)" />
                    <path d="M5 -1.7V1.7" stroke="#fff9bd" strokeWidth="1.6" />
                  </g>
                )}
              </g>
              {i > 0 && (
                <g data-load={cargo}>
                  <animateMotion {...timing} />
                  <animate
                    {...cycle}
                    attributeName="opacity"
                    values="1;0;0"
                    keyTimes={`0;${stop};1`}
                    calcMode="discrete"
                  />
                  <path
                    d="M-5 -2L-3 -5 0 -4 3 -6 5 -1 3 1 -4 1Z"
                    fill={pigment.shadow}
                    stroke="#251f24"
                    strokeWidth=".6"
                  />
                  <path
                    d={
                      crystal
                        ? "M-4 -1L-3 -6 -1 -3 2 -8 3 -4 5 -5 3 -1Z"
                        : "M-5 -2L-4 -5 -1 -4 1 -6 4 -5 4 -2 0 -1Z"
                    }
                    fill={pigment.body}
                  />
                  <path
                    d={
                      crystal
                        ? "M-3 -6L-1 -1 -3 -2ZM2 -8L2 -2 0 -1ZM5 -5L3 -1 1 -1Z"
                        : "M-2 -4L0 -2 -1 -1ZM2 -5L1 -2 5 -3 4 -5Z"
                    }
                    fill={pigment.shadow}
                  />
                  <path
                    d={crystal ? "M-3 -5L-2 -2M2 -7L0 -2" : "M-4 -4L-2 -4M1 -5L3 -5"}
                    stroke={pigment.light}
                    strokeWidth=".96"
                  />
                </g>
              )}
            </g>
          );
        })}
    </g>
  );
}

function Pipeline({ d, moving, stage = 1 }: { d: string; moving: boolean; stage?: number }) {
  const pulses = Math.min(3, stage);
  const step = 100 / pulses;
  const cycle = {
    attributeName: "stroke-dashoffset",
    from: "0",
    to: String(-step),
    dur: (stage === 4 ? 5 : 7) / pulses + "s",
    repeatCount: "indefinite",
  };
  return (
    <g data-supply="isotope" data-pulses={pulses} fill="none">
      <path d={d} stroke="#241c1b" strokeWidth="7" strokeDasharray="3 15" />
      <path d={d} stroke="#463d37" strokeWidth="5.6" />
      <path d={d} stroke="#cab791" strokeWidth="4.4" />
      <path d={d} stroke="#155347" strokeWidth="3.3" />
      <path d={d} stroke="#60ae7e" strokeWidth="1.3" />
      {moving && (
        <>
          <path
            d={d}
            stroke="#a5ffae"
            strokeWidth="4"
            pathLength="100"
            strokeDasharray={`10 ${step - 10}`}
            opacity=".8"
          >
            <animate {...cycle} />
          </path>
          <path
            d={d}
            stroke="#f1ffbd"
            strokeWidth="1.7"
            pathLength="100"
            strokeDasharray={`4 ${step - 4}`}
          >
            <animate {...cycle} />
          </path>
        </>
      )}
      <path d={d} stroke="#4e3729" strokeWidth="6.8" strokeDasharray="2.3 15.7" />
      <path d={d} stroke="#edba6d" strokeWidth="5.2" strokeDasharray="1 17" />
    </g>
  );
}

export function Transport({ roads, moving }: { roads: Route[]; moving: boolean }) {
  return (
    <>
      <defs>
        <linearGradient id="headlight">
          <stop stopColor="#fff5a8" stopOpacity=".75" />
          <stop offset="1" stopColor="#fff5a8" stopOpacity="0" />
        </linearGradient>
      </defs>
      {roads.map(({ d, cargo, stage }, i) =>
        cargo === "isotope" ? (
          <Pipeline d={d} stage={stage} moving={moving} key={d} />
        ) : cargo ? (
          <Convoy route={roads[i]} moving={moving} key={d} />
        ) : (
          moving && (
            <g key={d}>
              <animateMotion
                path={d}
                dur={12 + (i % 4) + "s"}
                begin={-i * 3 + "s"}
                repeatCount="indefinite"
                rotate="auto"
                keyPoints="0;1;0"
                keyTimes="0;0.5;1"
                calcMode="linear"
              />
              <rect x="-3.5" y="-1.7" width="7" height="3.6" rx=".7" fill="#281e13" />
              <rect x="-3" y="-2.5" width="4.3" height="2.7" fill="#e79640" />
              <circle cx="3" r="1" fill="#fff4b1" />
            </g>
          )
        ),
      )}
    </>
  );
}
