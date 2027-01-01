import type { Plot } from "./terrain";

// Five cells on each side of the emitter's footing. Both banks show the same
// fraction of completed generator levels, leaving room for the label between.
const bank = "M-50 26 C-132 21 -193 -6 -190 -48";
const dome = "M-201 -55 C-201 -231 -126 -342 0 -342 S201 -231 201 -55 Q0 80 -201 -55Z";
export function Shield({ plot, moving }: { plot: Plot; moving: boolean }) {
  const progress = Math.min(1, plot.level / plot.maxLevel);
  // Tip projected above the base in the same 358-unit footprint as Industry.
  const tip = [-272, -282, -290, -296][plot.stage - 1];
  return (
    <g className="shield-generator">
      <defs>
        <radialGradient id="field" cy=".87" r=".89">
          <stop offset=".43" stopColor="#30e4ff" stopOpacity=".02" />
          <stop offset=".88" stopColor="#3debe4" stopOpacity=".16" />
          <stop offset="1" stopColor="#acffff" stopOpacity=".42" />
        </radialGradient>
        <pattern id="cells" patternUnits="userSpaceOnUse" width="72" height="42">
          <path
            d="M12 0H36L48 21 36 42H12L0 21ZM48 21H72"
            stroke="#adfaff"
            strokeWidth="1.8"
            fill="none"
          />
        </pattern>
      </defs>
      <g>
        <path d={dome} fill="url(#field)" stroke="#77fcf7" strokeOpacity=".78" strokeWidth="3" />
        <path d={dome} fill="url(#cells)" opacity={0.13 + 0.15 * progress} />
        {moving && (
          <path
            d={dome}
            fill="none"
            stroke="#d3ffff"
            strokeWidth="4"
            pathLength="100"
            strokeDasharray="9 91"
          >
            <animate
              attributeName="stroke-dashoffset"
              from="0"
              to="-100"
              dur="9s"
              repeatCount="indefinite"
            />
            <animate attributeName="opacity" values="0;.85;0;0" dur="9s" repeatCount="indefinite" />
          </path>
        )}
      </g>
      {[-1, 1].map((side) => (
        <g key={side} transform={`scale(${side} 1)`} fill="none">
          <path d={bank} stroke="#182729" strokeWidth="17" />
          <path d={bank} stroke="#458984" strokeWidth="9" pathLength="100" strokeDasharray="17 3" />
          <path
            d={bank}
            stroke="#35f9eb"
            strokeOpacity=".22"
            strokeWidth="20"
            pathLength="100"
            strokeDasharray={`${100 * progress} 100`}
          />
          <path
            d={bank}
            stroke="#8ffff9"
            strokeWidth="9"
            pathLength="100"
            strokeDasharray={`${100 * progress} 100`}
          />
          <path
            d={bank}
            stroke="#182729"
            strokeWidth="11"
            pathLength="100"
            strokeDasharray="0 17 3 0"
          />
        </g>
      ))}
      <circle cy={tip} r={17 + progress * 21} fill="url(#signal)">
        {moving && (
          <animate attributeName="opacity" values=".65;1;.65" dur="4.3s" repeatCount="indefinite" />
        )}
      </circle>
    </g>
  );
}
