import type { Plot } from "./terrain";

type Anchor = [number, number];

function Light({ at, color, seconds = 4 }: { at: Anchor; color: string; seconds?: number }) {
  return (
    <g transform={`translate(${at.join(" ")})`}>
      <animate
        attributeName="opacity"
        values="0;0;.9;.4;1;0;0"
        keyTimes="0;.25;.38;.52;.6;.7;1"
        dur={seconds + "s"}
        repeatCount="indefinite"
      />
      <circle r="9" fill={color} opacity=".2" />
      <circle r="4" fill={color} opacity=".55" />
      <circle r="1.7" fill="#ffffcd" />
    </g>
  );
}

function Drill({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {/* The highlights travel down the auger's spiral and dust kicks out of the pit. */}
      {[0, 1, 2].map((n) => (
        <path key={n} d="M-6 2Q3 1 7 -3" fill="none" stroke="#fff4cc" strokeWidth="2">
          <animateTransform
            attributeName="transform"
            type="translate"
            from="0 -45"
            to="0 -4"
            dur="1.6s"
            begin={-0.53 * n + "s"}
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values="0;.88;.7;0"
            dur="1.6s"
            begin={-0.53 * n + "s"}
            repeatCount="indefinite"
          />
        </path>
      ))}
      {[-1, 1].map((side) => (
        <circle key={side} fill="url(#steam)">
          <animateMotion
            path={`M0 0q${side * 12} -16 ${side * 29} -14`}
            begin={side < 0 ? "-1.1s" : "0s"}
            dur="2.1s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="r"
            values="4;16;27"
            begin={side < 0 ? "-1.1s" : "0s"}
            dur="2.1s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values=".9;.6;0"
            begin={side < 0 ? "-1.1s" : "0s"}
            dur="2.1s"
            repeatCount="indefinite"
          />
        </circle>
      ))}
    </g>
  );
}

function Bubbles({ at, height }: { at: Anchor; height: number }) {
  return (
    <g transform={`translate(${at.join(" ")})`}>
      {[0, 1, 2, 3].map((i) => {
        const t = { begin: -i * 0.68 - (at[0] % 5) + "s", dur: "2.8s", repeatCount: "indefinite" };
        return (
          <circle key={i} r={i % 2 ? 1.4 : 2.1} fill="#e1ff80">
            <animateMotion
              {...t}
              path={`M${i * 3 - 5} 0 q5 ${-height / 4} 0 ${-height / 2} t0 ${-height / 2}`}
            />
            <animate {...t} attributeName="opacity" values="0;1;.92;0" />
          </circle>
        );
      })}
    </g>
  );
}

// These points use the same bottom-aligned square as the underlying model,
// at half scale. Each stage has its own drill, tank and window positions.
function Details({ type, stage }: Plot) {
  const i = stage - 1;
  switch (type) {
    case "TITANIUM_MINE": {
      const [x, y] = [
        [110, 139],
        [82, 153],
        [90, 147],
        [64, 137],
      ][i];
      return (
        <>
          <Drill x={x} y={y} />
          {stage === 4 && <Drill x={92} y={137} />}
        </>
      );
    }
    case "SILICATE_MINE": {
      const [x, y] = [
        [127, 118],
        [137, 100],
        [110, 104],
        [80, 85],
      ][i];
      return (
        <g transform={`translate(${x} ${y})`}>
          {[0, 1, 2].map((n) => (
            <path
              key={n}
              transform={`translate(${-n * 16} ${n * 13})`}
              d="M0 -12L2 -2 9 0 2 2 0 12 -2 2 -9 0 -2 -2Z"
              fill="#d2ffff"
            >
              <animate
                attributeName="opacity"
                values="0;0;1;0;0"
                keyTimes="0;.4;.47;.57;1"
                dur="5.1s"
                begin={-n * 1.6 + "s"}
                repeatCount="indefinite"
              />
            </path>
          ))}
        </g>
      );
    }
    case "ISOTOPE_COLLECTOR": {
      const tanks: Anchor[][] = [
        [[86, 112]],
        [
          [58, 115],
          [112, 115],
        ],
        [
          [55, 108],
          [88, 108],
          [120, 112],
        ],
        [
          [64, 110],
          [90, 90],
          [114, 111],
        ],
      ];
      return (
        <>
          {tanks[i].map(([x, y]) => (
            <Bubbles at={[x, y]} key={x} height={i === 3 && x !== 90 ? 29 : 38} />
          ))}
        </>
      );
    }
    case "SHIPYARD": {
      const [x, y] = [
        [95, 108],
        [110, 94],
        [103, 102],
        [93, 103],
      ][i];
      return (
        <g transform={`translate(${x} ${y})`}>
          <Light at={[0, 0]} color="#77ddff" seconds={3.5} />
          {[0, 1, 2, 3].map((n) => (
            <path key={n} d="M0 0l-2 3" stroke="#ffde73" strokeWidth="1.5">
              <animateMotion
                path={`M0 0 Q${n * 6 - 10} -10 ${n * 10 - 16} 18`}
                dur="3.5s"
                keyPoints="0;0;1;1"
                keyTimes="0;.38;.56;1"
                calcMode="linear"
                repeatCount="indefinite"
              />
              <animate
                attributeName="opacity"
                values="0;0;1;0;0"
                keyTimes="0;.38;.4;.56;1"
                dur="3.5s"
                repeatCount="indefinite"
              />
            </path>
          ))}
        </g>
      );
    }
    case "PLANETARY_DEFENSE":
      return (
        <Light
          at={
            (
              [
                [129, 70],
                [149, 15],
                [145, 15],
                [127, 31],
              ] as Anchor[]
            )[i]
          }
          color="#ff5721"
          seconds={3.2}
        />
      );
    case "SHIELD_GENERATOR":
      return null;
    default: {
      const windows: Record<typeof type, Anchor[][]> = {
        HOUSING_BLOCK: [
          [
            [37, 128],
            [99, 135],
          ],
          [
            [42, 112],
            [115, 139],
          ],
          [
            [34, 120],
            [114, 68],
          ],
          [
            [45, 83],
            [131, 115],
          ],
        ],
        GOVERNMENT_BUILDING: [
          [[90, 143]],
          [
            [90, 147],
            [150, 124],
          ],
          [[90, 135]],
          [
            [89, 138],
            [108, 76],
          ],
        ],
        TRADING_HUB: [
          [[79, 117]],
          [[88, 148]],
          [
            [70, 111],
            [101, 137],
          ],
          [
            [69, 104],
            [114, 135],
          ],
        ],
        STORAGE: [
          [[119, 106]],
          [[57, 112]],
          [
            [50, 116],
            [128, 107],
          ],
          [
            [53, 85],
            [102, 138],
          ],
        ],
      };
      return (
        <>
          {windows[type][i].map(([x, y], n) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <ellipse fill="url(#lamp)" rx="16" ry="10">
                <animate
                  attributeName="opacity"
                  values=".04;.86;.68;.12;.04"
                  dur={6 + (x % 7) + "s"}
                  begin={-n * 3 - (x % 5) + "s"}
                  repeatCount="indefinite"
                />
              </ellipse>
            </g>
          ))}
        </>
      );
    }
  }
}
export function BuildingActivity({ plot }: { plot: Plot }) {
  return (
    <g transform="translate(-179 -336) scale(2)" data-activity={plot.type}>
      <Details {...plot} />
    </g>
  );
}
