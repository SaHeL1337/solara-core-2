import { Rename } from "../Names";
import { type ReactNode, useState, useMemo, memo, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Globe2,
  X,
  ChevronRight,
  Crosshair,
  Pause,
  Play,
  Tags,
  ChevronsUp,
  ChevronsDown,
  Hammer,
} from "lucide-react";
import type { Planet } from "@/context/GameContext";
import { layout, routes, type Plot } from "./terrain";
import { buildingArt, buildingStage } from "@/lib/buildingArt";
import { Ground } from "./Landscape";
import { Transport } from "./Transport";
import { Launches } from "./Launch";
import type { Departure } from "@/lib/shipProduction";
import { Weather } from "./Atmosphere";
import { BuildingActivity } from "./BuildingActivity";
import { Shield } from "./Shield";
import type { PlanetType } from "@/lib/planets";
import "./colony.css";

type Props = {
  planet: Planet;
  departures: Departure[];
  buildings: Record<string, { level: number; name: string; maxLevel: number }>;
  queue: { buildingType: string; status: string }[];
};

function Industry({ plot: p, moving }: { plot: Plot; moving: boolean }) {
  const { type, x, y, size } = p;

  return (
    <g transform={`translate(${x} ${y}) scale(${size / 358})`}>
      {p.level > 0 && (
        <>
          {type === "SHIELD_GENERATOR" ? (
            <Shield plot={p} moving={moving} />
          ) : (
            moving && <BuildingActivity plot={p} />
          )}
          {type === "TITANIUM_MINE" &&
            p.stage > 1 &&
            moving &&
            [0, 1, 2, 3].map((n) => (
              <circle key={n} fill="url(#steam)">
                <animateMotion
                  path={p.stage === 2 ? "M107 -140 q10 -52 94 -105" : "M78 -269 q10 -52 94 -105"}
                  dur="6s"
                  begin={-1.5 * n + "s"}
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="r"
                  values="15;42;85"
                  dur="6s"
                  begin={-1.5 * n + "s"}
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values=".72;.38;0"
                  dur="6s"
                  begin={-1.5 * n + "s"}
                  repeatCount="indefinite"
                />
              </circle>
            ))}
        </>
      )}
      {p.building && (
        <g transform={p.level ? "translate(134 -60)" : "translate(0 0)"}>
          <use href="#site-crane" transform="translate(140 -245) scale(-1.6 1.6)" />
          {moving &&
            [0, 1, 2, 3, 4].map((i) => (
              <path key={i} stroke="#ffda77" strokeWidth="3.2" d="M0 0l-4 5">
                <animateMotion
                  path={`M-91 -108 q${i * 8 - 32} -18 ${i * 15 - 57} 49`}
                  dur="3.2s"
                  begin={-0.08 * i + "s"}
                  keyPoints="0;1;1"
                  keyTimes="0;.23;1"
                  calcMode="linear"
                  repeatCount="indefinite"
                />
                <animate
                  attributeName="opacity"
                  values="1;0;0"
                  keyTimes="0;.23;1"
                  dur="3.2s"
                  begin={-0.08 * i + "s"}
                  repeatCount="indefinite"
                />
              </path>
            ))}
          <circle cx="-91" cy="-108" r="8" fill="url(#signal)">
            {moving && (
              <animate
                attributeName="opacity"
                values="0;1;0;1;0;0;0;0"
                dur="1.6s"
                repeatCount="indefinite"
              />
            )}
          </circle>
        </g>
      )}
    </g>
  );
}

function Structure({ plot: p }: { plot: Plot }) {
  if (!p.level) return null;
  const { x, y, size, type } = p;
  const id = "art-" + type;
  return (
    <g transform={`translate(${x} ${y}) scale(${size / 358})`}>
      <defs>
        <image
          id={id}
          href={buildingArt(type, p.level)}
          x="-179"
          y="-336"
          width="358"
          height="358"
          preserveAspectRatio="xMidYMax meet"
        />
      </defs>
      {/* Project this particular model's silhouette onto the soil. */}
      <use href={"#" + id} transform="matrix(1 .06 -.58 -.21 20 -20)" filter="url(#cast-shadow)" />
      <ellipse cx="35" cy="-29" rx="206" ry="55" fill="url(#shade)" transform="rotate(6)" />
      <ellipse cy="-23" rx="190" ry="54" fill="url(#shade)" />
      <use href={"#" + id} />
    </g>
  );
}

const shortNames: Record<Plot["type"], string> = {
  TITANIUM_MINE: "Titanium",
  SILICATE_MINE: "Silicate",
  ISOTOPE_COLLECTOR: "Isotopes",
  TRADING_HUB: "Trading hub",
  GOVERNMENT_BUILDING: "Government",
  PLANETARY_DEFENSE: "Defense",
  HOUSING_BLOCK: "Housing",
  SHIPYARD: "Shipyard",
  STORAGE: "Storage",
  SHIELD_GENERATOR: "Shield",
};
const worlds: PlanetType[] = ["BANDED", "VERDANT", "OCEAN", "ICE", "RINGED", "VOLCANIC"];
const caption = (type: PlanetType) => type[0] + type.slice(1).toLowerCase();
type SceneProps = Props & { type: PlanetType; change: (type: PlanetType) => void };

function Scene({ planet, buildings, queue, departures, type, change }: SceneProps) {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = stage.current!;
    const observer = new IntersectionObserver(([entry]) => {
      for (const svg of node.querySelectorAll<SVGSVGElement>("svg.colony-land")) {
        if (entry.isIntersecting) svg.unpauseAnimations();
        else svg.pauseAnimations();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [labels, setLabels] = useState(() => {
    const saved = localStorage.getItem("colonyLabels");
    return saved === "levels" || saved === "off" ? saved : "on";
  });
  const nextLabel = labels === "levels" ? "on" : labels === "on" ? "off" : "levels";
  const labelAction =
    nextLabel === "on" ? "Show names" : nextLabel === "off" ? "Hide labels" : "Show levels";
  const [moving, setMoving] = useState(() => {
    const preference = localStorage.getItem("colonyMotion");
    return preference
      ? preference === "on"
      : !matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const actual = planet.planetType ?? "BANDED";
  const next = worlds[(worlds.indexOf(type) + 1) % worlds.length];
  const preview = type !== actual;
  const { plots, roads } = useMemo(() => {
    const plots: Plot[] = layout(type, planet.id)
      .map(({ type: key, x, y }) => {
        const b = buildings[key],
          level = b?.level ?? 0;
        const stage = buildingStage(level);
        const compact = type === "OCEAN" ? 0.83 : type === "RINGED" ? 0.9 : 0.95;
        const size =
          (60 + y * 0.145) *
          [0.6, 0.64, 0.76, 0.89, 1.02][stage] *
          compact *
          (key === "GOVERNMENT_BUILDING" ? 1.13 : 1);
        return {
          type: key,
          x,
          y,
          name: b?.name ?? key,
          maxLevel: b?.maxLevel ?? 1,
          level,
          stage,
          size,
          building: queue[0]?.buildingType === key && queue[0].status === "BUILDING",
        };
      })
      .filter((p) => p.level || p.building)
      .sort((a, b) => a.y - b.y);
    return { plots, roads: routes(plots) };
  }, [buildings, queue, type, planet.id]);
  const yard = plots.find((p) => p.type === "SHIPYARD" && p.level);
  return (
    <div
      ref={stage}
      className="colony-stage"
      data-labels={labels}
      data-world={type}
      style={{ backgroundImage: "url(/scenes/terrain/" + type.toLowerCase() + ".webp)" }}
    >
      <Ground plots={plots} roads={roads} world={type} />
      <svg className="colony-land" viewBox="0 0 800 300" aria-hidden="true">
        <Transport roads={roads} moving={moving} />
      </svg>
      <svg className="colony-land" viewBox="0 0 800 300" aria-hidden="true">
        <defs>
          <clipPath id="crane">
            <path d="M46 131L57 62 91 39 100 46 151 27 152 87 146 88 146 40 86 69 77 131Z" />
          </clipPath>
          <image
            id="site-crane"
            clipPath="url(#crane)"
            href="/buildings/shipyard.webp"
            width="358"
            height="358"
          />
          <radialGradient id="lamp">
            <stop stopColor="#fff7ac" />
            <stop offset=".42" stopColor="#ffba40" stopOpacity=".73" />
            <stop offset="1" stopColor="#ff9a25" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="steam">
            <stop stopColor="#e9ddc9" stopOpacity=".72" />
            <stop offset="1" stopColor="#dcd6c7" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="signal">
            <stop stopColor="white" />
            <stop offset=".18" stopColor="#80fdff" stopOpacity=".83" />
            <stop offset="1" stopColor="#29d3ff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="shade">
            <stop stopColor="#0d070e" stopOpacity=".96" />
            <stop offset=".58" stopColor="#180f15" stopOpacity=".73" />
            <stop offset="1" stopColor="#110d16" stopOpacity="0" />
          </radialGradient>
          <filter id="cast-shadow" colorInterpolationFilters="sRGB">
            <feColorMatrix values="0 0 0 0 .065 0 0 0 0 .045 0 0 0 0 .11 0 0 0 .38 0" />
          </filter>
        </defs>
        <g className="colony-structures">
          {plots.map((p) => (
            <Structure key={p.type} plot={p} />
          ))}
        </g>
      </svg>
      <Ground plots={plots} roads={roads} world={type} front />
      <svg className="colony-land" viewBox="0 0 800 300" aria-hidden="true">
        {plots.map((p) => (
          <Industry plot={p} key={p.type} moving={moving} />
        ))}
        {moving && yard && <Launches yard={yard} departures={departures} />}
      </svg>
      <svg className="colony-land" viewBox="0 0 800 300" aria-hidden="true">
        {moving && <Weather world={type} />}
      </svg>
      {plots.map((p) => (
        <Link
          className="colony-site"
          data-site={p.type}
          key={p.type}
          style={{
            left: p.x / 8 + "%",
            top: (p.y + 4) / 3 + "%",
            width: p.size / 8 + "%",
            height: (p.size * 0.84) / 3 + "%",
          }}
          to={"/buildings#" + p.type}
          aria-label={p.name + ", level " + p.level + (p.building ? ", under construction" : "")}
        >
          <span>
            <em data-short={shortNames[p.type]}>{p.name}</em>
            <b>
              {p.building && <Hammer size={13} />}
              {p.level}
            </b>
          </span>
        </Link>
      ))}
      <div className="colony-tools">
        <div className="world-switch" data-preview={preview}>
          <button
            type="button"
            className="preview-world"
            aria-label={
              (preview ? caption(type) + " preview. " : "") + "Preview " + caption(next) + " world"
            }
            title={"Preview " + caption(next) + " terrain · visual only"}
            onClick={() => change(next)}
          >
            <Globe2 size={16} /> {preview ? caption(type) : "Preview"} <ChevronRight size={14} />
          </button>
          {preview && (
            <button
              type="button"
              title={"Return to " + caption(actual) + " world"}
              aria-label="Reset terrain preview"
              onClick={() => change(actual)}
            >
              <X size={15} aria-hidden /> Reset
            </button>
          )}
        </div>
        <button
          aria-label={labelAction + " on buildings"}
          onClick={() => {
            localStorage.setItem("colonyLabels", nextLabel);
            setLabels(nextLabel);
          }}
        >
          <Tags size={16} aria-hidden /> {labelAction}
        </button>
        <button
          aria-label={moving ? "Pause activity" : "Play activity"}
          title={moving ? "Pause activity" : "Play activity"}
          onClick={() => {
            localStorage.setItem("colonyMotion", moving ? "off" : "on");
            setMoving(!moving);
          }}
        >
          {moving ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}{" "}
          {moving ? "Pause" : "Play"}
        </button>
      </div>
    </div>
  );
}

// Dashboard countdowns rerender every second. Only rebuild the scene when
// the colony itself changes, not when a resource counter ticks.
function sameColony(a: SceneProps, b: SceneProps) {
  return (
    a.type === b.type &&
    a.departures === b.departures &&
    a.planet.id === b.planet.id &&
    a.planet.planetType === b.planet.planetType &&
    Object.keys(a.buildings).length === Object.keys(b.buildings).length &&
    Object.entries(a.buildings).every(
      ([key, v]) =>
        v.level === b.buildings[key]?.level &&
        v.name === b.buildings[key]?.name &&
        v.maxLevel === b.buildings[key]?.maxLevel,
    ) &&
    a.queue.length === b.queue.length &&
    a.queue.every(
      (q, i) => q.status === b.queue[i].status && q.buildingType === b.queue[i].buildingType,
    )
  );
}
const StableScene = memo(Scene, sameColony);
export default function Colony({ protection, ...props }: Props & { protection: ReactNode }) {
  const { planet } = props;
  const [compact, setCompact] = useState(() => localStorage.getItem("compactColony") === "yes");
  const actual = planet.planetType ?? "BANDED";
  const [type, change] = useState<PlanetType>(actual);
  const label = compact ? "Show colony" : "Hide colony";
  return (
    <section className="colony" aria-label="Colony view" data-compact={compact}>
      {!compact && (
        <div className="colony-panorama">
          <StableScene {...props} type={type} change={change} />
          {protection}
        </div>
      )}
      <div className="colony-title">
        <div className="planet-heading">
          <h1>{planet.name}</h1>
          <Rename label name={planet.name} planetId={planet.id} />
        </div>
        <span aria-live="polite">
          {caption(compact ? actual : type)} {compact || type === actual ? "world" : "preview"}
        </span>
        <Link to={"/map?x=" + planet.x + "&y=" + planet.y}>
          <Crosshair size={15} /> [{planet.x}, {planet.y}] View map
        </Link>
      </div>
      {compact && protection}
      <button
        className="colony-fold"
        aria-expanded={!compact}
        title={label}
        aria-label={label}
        onClick={() => {
          localStorage.setItem("compactColony", compact ? "no" : "yes");
          setCompact(!compact);
        }}
      >
        {compact ? <ChevronsDown size={16} /> : <ChevronsUp size={16} />} {label}
      </button>
    </section>
  );
}
