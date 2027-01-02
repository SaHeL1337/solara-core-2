import { pirateArt } from "./pirateArt";
import { colors, grades, type Field } from "./Mining";
function OreMark({ field: f }: { field: Field }) {
  const tint = (
    {
      Metallic: "#a4daff",
      Crystalline: "#6cffff",
      Radioactive: "#abff76",
      Mixed: "#f1ab8a",
      Ancient: "#ffce69",
    } as Record<string, string>
  )[f.composition];
  return (
    <svg viewBox="0 0 100 100" className="ore-mark" aria-hidden="true" fill={tint}>
      {f.depletedAt || f.rarity === 5
        ? [0, 35, 69, 117, 185, 213, 284, 312].map((a) => (
            <path
              key={a}
              transform={"rotate(" + a + " 50 50)"}
              d="M47 6l5 -5 7 6 -4 5 -7 -1Z"
              opacity=".8"
            />
          ))
        : null}
      {!f.depletedAt && (
        <>
          {f.rarity > 0 && (
            <circle
              cx="50"
              cy="50"
              r="48"
              stroke={colors[f.rarity]}
              strokeDasharray={f.rarity === 5 ? "6 4" : "34 41.4"}
              strokeWidth={f.rarity >= 2 ? 4 : 2}
              fill="none"
            />
          )}
          {f.composition === "Metallic" ? (
            <path
              d="M25 51l14 3 6 -12 12 3 15 -14M41 49l9 15 -4 8"
              stroke={tint}
              strokeWidth="3"
              fill="none"
            />
          ) : (
            [0, 1, 2].map((i) => (
              <g
                key={i}
                transform={
                  "translate(" +
                  (40 + 10 * i) +
                  " " +
                  (42 + (i % 2) * 9) +
                  ") rotate(" +
                  (i * 32 - 15) +
                  ")"
                }
              >
                <path d="M0 0l-4 -11 5 -14 5 15 -2 9Z" />
                <path fill="#142f45" opacity=".6" d="M1 -25L6 -10 4 -1 1 0Z" />
              </g>
            ))
          )}
          {f.miners > 0 && (
            <g className="ore-spark" stroke="#fff1bc" strokeWidth="3">
              <path d="M92 80L55 53M50 46l10 14m-12 -6h16M55 44v18" />
              <circle cx="55" cy="53" r="5" />
            </g>
          )}
        </>
      )}
    </svg>
  );
}
import { ownershipLabels, planetArt, type Ownership } from "@/lib/planets";
import { Flag, Diamond, Circle } from "lucide-react";
import { stellarNames } from "./SolarSystem";
import { memo, useMemo } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Marker, Tooltip } from "react-leaflet";
import L from "leaflet";
import type { SpaceObject } from "./MapContextMenu";

export function OwnershipMark({ state }: { state: Ownership }) {
  const Icon = { own: Flag, other: Diamond, empty: Circle }[state];
  return (
    <i className={"planet-mark " + state} aria-hidden="true">
      <Icon
        size={state === "own" ? 12 : 9}
        fill={state === "empty" ? "none" : "currentColor"}
        strokeWidth={3}
      />
    </i>
  );
}

function variant({ x, y }: SpaceObject) {
  return Math.floor((Math.sin(x * 12.9898 + y * 78.233) + 1) * 43758.5453);
}

export function markerArt(object: SpaceObject) {
  if (object.site?.kind==="WRECK" || object.site?.kind==="CACHE") return "wreck";
  if (object.type === "site") return object.site?.kind==="PIRATE"?pirateArt(object.site.suggestion):"signal";
  if (object.type === "planet") return planetArt(object.planetType);
  return object.type === "anomaly" ? "black_hole" : object.type;
}

type MarkerProps = {
  object: SpaceObject;
  origin: { x: number; y: number } | null;
  zoom: number;
  control?: Ownership;
  selected: boolean;
  labelStar: boolean;
  mining: boolean;
  scanning: boolean;
  onSelect: (object: SpaceObject) => void;
};

export const MapMarker = memo(function MapMarker({
  object,
  origin,
  zoom,
  control,
  selected,
  labelStar,
  mining,
  scanning,
  onSelect,
}: MarkerProps) {
  const owned = control === "own";
  const art = markerArt(object);
  const closed = object.wormhole?.isClosed;
  const siege = object.conquest?.isActive;
  const scan = object.scanStatus;
  const details = [
    object.field
      ? object.field.depletedAt
        ? "Debris"
        : grades[object.field.rarity] +
          " · " +
          object.field.composition +
          " · " +
          object.field.available.toLocaleString() +
          " ore"
      : object.name,
    object.star && stellarNames[object.star.stellarClass],
    object.site?.suggestion && object.site.suggestion + " Fighters for full loot",
    object.commander ? object.commander.name : control && ownershipLabels[control],
    closed ? "Closed" : object.wormhole && "Threat " + object.wormhole.threatLevel + "/5",
    siege && "Under conquest",
    mining && "Mining",
    scanning && "Scanning",
    scan === "stale" && "Old intelligence",
  ]
    .filter(Boolean)
    .join(" · ");
  const icon = useMemo(() => {
    if (zoom <= 2 && object.star) {
      const spacing = 26 * 2 ** zoom;
      const hit = Math.max(12, Math.min(42, spacing));
      const size = Math.max(6, Math.min(26, spacing * 0.53));
      const home = object.star.owned;
      return L.divIcon({
        className: "sector-marker atlas-marker",
        iconSize: [hit,hit],
        iconAnchor: [hit / 2, hit / 2],
        html: renderToStaticMarkup(
          <div
            className={["atlas-star",object.star.stellarClass,home && "home",selected && "chosen"].filter(Boolean).join(" ")}
            style={{width:size,height:size}}
          >
            <img src="/assets/map/star.svg" alt={details} />
            {home && <i className="atlas-home" />}
          </div>,
        ),
      });
    }
    // At zoom 4 adjacent objects can be 48px apart. Keep touch targets separate.
    const scale = zoom === 3 ? 0.44 : zoom === 4 ? 0.72 : zoom === 6 ? 1.65 : 1;
    const legacy = object.system?.legacy || object.star?.legacy;
    const diameter =
      art === "colony"
        ? 68
        : art === "planet_4"
          ? 70
          : object.type === "planet"
            ? 55
            : object.type === "wormhole"
              ? 64
              : object.type === "anomaly"
                ? 67
                : 43;
    const size = object.star
      ? legacy
        ? zoom <= 4
          ? 44
          : zoom === 5
            ? 62
            : 106
        : zoom === 3
          ? 54
          : zoom === 4
            ? 86
            : zoom === 5
              ? 130
              : 184
      : Math.round(diameter * scale * (legacy ? 0.78 : 1));
    const hit = Math.max(42, object.star ? Math.round(size * 0.62) : size);
    const image = `/assets/map/${art}.svg`;
    const rotation = object.type === "asteroid" ? (variant(object) % 70) - 35 : 0;
    const classes = [
      "celestial",
      object.field?.depletedAt && "debris",
      art === "colony" ? "banded-planet" : art,
      object.star?.stellarClass,
      object.star?.owned && "settled-star",
      object.star?.owned && !labelStar && "unlabelled-home",
      owned && "owned",
      control === "other" && "inhabited",
      closed && "closed",
      selected && "selected",
    ]
      .filter(Boolean)
      .join(" ");
    return L.divIcon({
      className: "sector-marker",
      iconSize: [hit, hit],
      iconAnchor: [hit / 2, hit / 2],
      tooltipAnchor: [0, -hit / 2],
      html: renderToStaticMarkup(
        <div
          className={classes}
          data-threat={object.wormhole?.threatLevel}
          style={{ width: size, height: size }}
        >
          {object.type === "planet" ? (
            <picture>
              {/* #spin targets the surface animation. A distinct URL keeps its
                  animation clock separate from cached stills in other views. */}
              <source
                media="(prefers-reduced-motion: no-preference)"
                srcSet={`${image}?motion=1#spin`}
              />
              <img src={image} alt={details} />
            </picture>
          ) : (
            <img src={image} alt={details} style={{ transform: `rotate(${rotation}deg)` }} />
          )}
          {object.field && art !== "wreck" && <OreMark field={object.field} />}
          {zoom >= 5 && object.site?.suggestion && (
            <span className="threat-mark" aria-hidden="true">{object.site.suggestion}</span>
          )}
          {object.wormhole && !closed && object.wormhole.threatLevel >= 4 && (
            <span className="threat-mark">!</span>
          )}
          {control && <OwnershipMark state={control} />}
          {siege && <span className="siege-ring" />}
          {selected && <span className="target-ring" />}
          {mining && <span className="mining-dot" />}
          {scanning ? (
            <span className="scan-wave" />
          ) : (
            (scan === "stale" || scan === "success" || scan === "failed") && (
              <span className={"scan-badge " + scan}>
                {scan === "stale" ? "◷" : scan === "success" ? "✓" : "×"}
              </span>
            )
          )}
          {object.star && labelStar && <span className="star-name">{object.name}</span>}
          {zoom === 6 && !owned && object.type === "planet" && !legacy && (
            <span className="colony-name">{object.name}</span>
          )}
          {owned && zoom >= 4 && <span className="colony-name">{object.name}</span>}
        </div>,
      ),
    });
  }, [
    object,
    control,
    art,
    zoom,
    closed,
    siege,
    scan,
    owned,
    selected,
    labelStar,
    mining,
    scanning,
    details,
  ]);
  return (
    <Marker
      icon={icon}
      position={[object.y, object.x]}
      riseOnHover
      zIndexOffset={selected ? 1000 : owned || object.star?.owned ? 100 : 0}
      eventHandlers={{ click: () => onSelect(object) }}
    >
      {!selected && (
        <Tooltip direction="top" className="sector-tooltip">
          {details}{" "}
          <span>
            [{object.x}, {object.y}]
          </span>
          {origin && <span>{Math.hypot(object.x - origin.x, object.y - origin.y).toFixed(1)} ly</span>}
        </Tooltip>
      )}
    </Marker>
  );
});
