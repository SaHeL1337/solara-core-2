import { useEffect, useRef, useState } from "react";
import { shipArt } from "@/lib/shipArt";
import type { Departure } from "@/lib/shipProduction";
import type { Plot } from "./terrain";
import "./launch.css";

type Model = { width: number; outline: string; engines: [number, number][] };

// Trace the shipyard portraits in a 250-unit square. Engine nozzles use the
// same coordinates as the hull, so exhaust follows the bank into flight.
const models: Record<string, Model> = {
  FIGHTER: {
    width: 52,
    engines: [
      [187, 56],
      [209, 66],
    ],
    outline:
      "M16 208L46 155 63 130 72 102 58 76 37 86 65 36 78 28 76 60 128 67 151 59 162 62 175 51 185 50 193 58 193 64 204 60 214 66 213 75 194 89 190 96 227 126 245 110 236 148 206 177 215 145 149 134 121 163 112 162 69 190Z M143 138L129 152 125 150Z",
  },
  SENTINEL: {
    width: 62,
    engines: [
      [178, 39],
      [233, 58],
    ],
    outline:
      "M4 197L41 161 14 178 13 175 40 150 45 147 43 138 62 103 83 84 110 65 116 64 135 57 135 45 143 40 156 13 168 8 166 31 182 34 186 45 181 57 162 71 174 76 175 88 182 91 194 79 195 62 215 47 225 28 235 22 233 48 240 61 238 75 218 91 212 90 208 103 211 115 195 143 177 144 142 182 131 188 78 232 76 229 111 189 91 209 89 205 113 178 119 165 143 134 153 121 170 101 161 98 142 116 116 125 120 103 111 101 96 113 91 136 62 159 50 161 7 200Z M119 96L126 95 150 73 148 62 133 75Z",
  },
  MINER: {
    width: 58,
    engines: [
      [209, 41],
      [220, 58],
    ],
    outline:
      "M5 160L13 137 34 117 49 116 60 96 60 87 69 78 88 75 97 68 101 54 113 50 116 31 119 48 129 51 127 72 134 69 135 47 176 28 196 31 209 38 214 51 225 53 226 62 218 67 228 74 226 113 189 128 185 143 164 152 155 143 142 166 130 181 110 194 103 210 83 221 66 209 63 181 82 157 100 143 114 142 122 126 104 135 82 128 71 139 60 141 52 157 56 174 33 192 15 187Z",
  },
  SCANNER: {
    width: 43,
    engines: [[186, 77]],
    outline:
      "M21 60L45 29 82 47 Q121 40 133 90 L144 90 144 16 147 16 148 84 167 69 Q192 55 193 88 L182 104 161 121 176 128 184 118 240 145 220 183 161 156 169 139 154 131 138 139 Q130 219 77 210 Q20 193 29 117 Q31 88 43 70Z",
  },
  COLONY_SHIP: {
    width: 78,
    engines: [
      [225, 37],
      [239, 48],
    ],
    outline:
      "M4 189L33 151 48 137 54 121 56 131 69 119 C48 18 149 -32 205 44L224 36 230 42 228 49 236 45 241 51 236 73 223 87C238 184 158 231 93 170L29 208 5 202Z M98 103 Q96 84 100 72 L120 89Z M101 65Q107 49 125 44L129 81 125 83Z M135 44Q154 44 164 57L141 75 139 78Z M166 111L182 121 182 81 176 85 176 102Z M155 161L147 126 154 118 182 131Q178 155 155 161Z M120 145L137 131 143 161Q129 156 120 145Z",
  },
  BATTLESHIP: {
    width: 76,
    engines: [
      [221, 31],
      [235, 42],
    ],
    outline:
      "M5 224L4 186 21 164 43 147 17 147 16 142 50 130 64 115 56 111 87 103 105 85 98 72 124 72 143 59 149 37 165 31 163 20 174 19 175 6 178 6 178 26 188 26 192 16 193 29 205 36 219 28 228 35 237 40 235 73 222 96 209 111 106 174 99 188 16 226Z",
  },
  BULWARK: {
    width: 74,
    engines: [
      [216, 27],
      [235, 39],
    ],
    outline:
      "M10 194L9 111 25 86 42 79 40 62 62 57 84 61 91 57 104 57 111 38 143 37 153 28 176 17 176 5 182 16 190 3 191 20 213 18 221 22 222 32 237 34 239 64 232 79 239 98 222 154 170 183 92 199 79 216 40 225 26 219Z M46 74L49 65 67 65 55 70Z",
  },
  DREADNOUGHT: {
    width: 85,
    engines: [
      [216, 30],
      [233, 47],
    ],
    outline:
      "M4 234L6 213 39 142 47 139 59 117 47 114 40 103 79 82 96 61 138 40 161 30 157 22 172 19 181 3 184 15 204 27 214 24 226 31 225 39 239 42 236 61 242 67 225 133 165 160 161 172 119 191 113 204 18 236Z",
  },
  EXCAVATOR: {
    width: 66,
    engines: [
      [57, 71],
      [64, 116],
      [57, 152],
    ],
    outline:
      "M57 58H71V54H160L195 62 237 58 295 72 238 85 195 79 183 84 181 90 227 108 246 111 217 139 237 139 295 153 237 166 195 160 160 169 70 169 70 165 57 165 57 140 84 139 64 138 64 89 87 89 88 85 69 83 57 83Z",
  },
};

function Hull({ type, shadow = false }: { type: string; shadow?: boolean }) {
  const model = models[type];
  const excavator = type === "EXCAVATOR";
  const size = model.width / (excavator ? 320 : 250);
  return (
    <g transform={`scale(${size}) translate(${excavator ? "-160 -120" : "-125 -125"})`}>
      {shadow ? (
        <path d={model.outline} fill="#100f1a" fillRule="evenodd" />
      ) : (
        <>
          <g className="launch-jets">
            {model.engines.map(([x, y]) => (
              <g key={x + "-" + y} transform={`translate(${x} ${y}) rotate(${excavator ? 180 : -34})`}>
                <path d="M-5 -12Q48 -8 112 0Q48 8 -5 12Z" fill="url(#jet-tail)" />
                <path d="M0 -7L58 0 0 7Z" fill="url(#jet-core)" />
              </g>
            ))}
          </g>
          <g clipPath={`url(#hull-${type})`}>
            {/* The excavator portrait is already banked in its SVG. Align its
          hull to the engine coordinates before the common flight turn. */}
            <image
              href={shipArt(type)}
              width={excavator ? 320 : 250}
              height={excavator ? 240 : 250}
              transform={excavator ? "rotate(23 160 120)" : undefined}
            />
          </g>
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
            <g transform={type === "EXCAVATOR" ? "scale(-1 1) rotate(34)" : undefined}>
              <Hull type={type} shadow />
            </g>
          </g>
          <g
            className="launch-ascent"
            onAnimationEnd={(e) => {
              if (e.currentTarget === e.target) setFlying((list) => list.filter((f) => f.id !== id));
            }}
          >
            <g transform={type === "EXCAVATOR" ? "scale(-1 1) rotate(34)" : undefined}>
              <Hull type={type} />
            </g>
          </g>
        </g>
      ))}
    </g>
  );
}
