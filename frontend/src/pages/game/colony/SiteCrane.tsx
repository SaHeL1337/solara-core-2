// A mobile lattice-boom crane at the edge of a live building site. The
// suspended welding head settles against the structure before it sparks.
export function SiteCrane({ upgrading, moving }: { upgrading: boolean; moving: boolean }) {
  return (
    <g transform={upgrading ? "translate(85 -4)" : undefined}>
      <ellipse cx="106" cy="-2" rx="66" ry="15" fill="url(#shade)" />
      <path
        d="M92 -32 138 -115 -103 -193 M138 -115 153 -33"
        stroke="#1b2126"
        strokeWidth="4"
        fill="none"
      />
      <path d="M135 -115 126 -33 M141 -115 151 -33" stroke="#e59238" strokeWidth="7" />
      <rect
        x="54"
        y="-25"
        width="104"
        height="24"
        rx="10"
        fill="#141d20"
        stroke="#54463a"
        strokeWidth="4"
      />
      {[69, 89, 109, 129, 145].map((x) => (
        <circle key={x} cx={x} cy="-12" r="6" fill="#52535a" stroke="#9c9181" strokeWidth="2" />
      ))}
      <path
        d="M53 -29 V-68 L64 -79 H93 V-52 H166 V-29 Z"
        fill="#bc6525"
        stroke="#30231c"
        strokeWidth="5"
      />
      <path d="M58 -45 V-66 L66 -74 H87 V-45 Z" fill="#133444" stroke="#fbaa32" strokeWidth="4" />
      <path d="M60 -65 L68 -72 H81 L60 -52 Z" fill="#83b5c3" />
      <path d="M94 -52 H164 M52 -34 H150" stroke="#f0b955" strokeWidth="6" />
      <g transform="translate(103 -56) rotate(34)">
        <path d="M0 -8 H-246 V8 H0 Z" fill="#20222d66" stroke="#4a2c20" strokeWidth="8" />
        <path d="M0 -8 H-246 V8 H0 Z" fill="none" stroke="#eb9025" strokeWidth="5" />
        <path d="M-247 -10 H-1" stroke="#ffe0a3" strokeWidth="2" />
        {Array.from({ length: 10 }, (_, i) => (
          <path
            key={i}
            d={`M${-i * 24} 8l-12 -16 -12 16`}
            stroke="#db8027"
            fill="none"
            strokeWidth="4"
          />
        ))}
        <circle r="10" fill="#736964" stroke="#392417" strokeWidth="4" />
      </g>
      <g transform="translate(-101 -193)">
        <path d="M-4 0V64 M4 0V64" fill="none" stroke="#222830" strokeWidth="3">
          {moving && (
            <animateTransform
              attributeName="transform"
              type="scale"
              values="1 1;1 1;1 .5;1 .5;1 1"
              keyTimes="0;.3;.58;.75;1"
              dur="4.8s"
              repeatCount="indefinite"
            />
          )}
        </path>
        <g>
          {moving && (
            <animateTransform
              attributeName="transform"
              type="translate"
              values="0 0;0 0;0 -32;0 -32;0 0"
              keyTimes="0;.3;.58;.75;1"
              dur="4.8s"
              repeatCount="indefinite"
            />
          )}
          <path d="M-9 60H9V70L0 82 -9 70 Z" fill="#f6972d" stroke="#322a29" strokeWidth="4" />
        </g>
        {moving && (
          <g transform="translate(0 82)">
            <circle r="22" fill="url(#signal)">
              <animate
                attributeName="opacity"
                values="1;.3;1;.7;1;0;0"
                keyTimes="0;.05;.07;.1;.14;.2;1"
                dur="4.8s"
                repeatCount="indefinite"
              />
            </circle>
            {[0, 1, 2, 3, 4].map((i) => (
              <path key={i} stroke="#ffda77" strokeWidth="3.2" d="M0 0l-4 5">
                <animateMotion
                  path={`M0 0 q${i * 8 - 32} -18 ${i * 15 - 57} 49`}
                  dur="4.8s"
                  begin={0.1 * i + "s"}
                  keyPoints="0;1;1"
                  keyTimes="0;.16;1"
                  calcMode="linear"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="1;0;0"
                  keyTimes="0;.16;1"
                  dur="4.8s"
                  begin={0.1 * i + "s"}
                  repeatCount="indefinite"
                />
              </path>
            ))}
          </g>
        )}
      </g>
    </g>
  );
}
