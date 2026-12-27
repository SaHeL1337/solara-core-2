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
    object.name,
    object.star && stellarNames[object.star.stellarClass],
    control && ownershipLabels[control],
    closed ? "Closed" : object.wormhole && "Threat " + object.wormhole.threatLevel + "/5",
    siege && "Under conquest",
    mining && "Mining",
    scanning && "Scanning",
    scan === "stale" && "Old intelligence",
  ]
    .filter(Boolean)
    .join(" · ");
  const icon = useMemo(() => {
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
    const rotation = object.type === "asteroid" ? (variant(object) % 70) - 35 : 0;
    const classes = [
      "celestial",
      art,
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
          <img
            src={`/assets/map/${art}.svg`}
            alt={details}
            style={{ transform: `rotate(${rotation}deg)` }}
          />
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
      zIndexOffset={selected ? 1000 : owned ? 100 : 0}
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
