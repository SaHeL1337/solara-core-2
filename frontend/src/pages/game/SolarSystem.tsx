import { memo, useMemo } from "react";
import { SVGOverlay, useMap } from "react-leaflet";
import { Focus, X } from "lucide-react";
import WikiLink from "@/wiki/WikiLink";
import type { SpaceObject } from "./MapContextMenu";

export const stellarNames = {
  YELLOW_DWARF: "Yellow dwarf",
  RED_DWARF: "Red dwarf",
  WHITE_STAR: "White star",
  BLUE_GIANT: "Blue giant",
  NEUTRON_STAR: "Neutron star",
};
export type StarInfo = {
  region?: { name: string; ore: number };
  stellarClass: keyof typeof stellarNames;
  planets: number;
  inhabited: number;
  asteroids: number;
  owned: boolean;
  legacy: boolean;
};
export type SystemInfo = { id: string; name: string; x: number; y: number; legacy: boolean };

export function StarDetails({ object, onClose }: { object: SpaceObject; onClose: () => void }) {
  const map = useMap();
  const star = object.star!;
  return (
    <>
      <header className="selection-header">
        <img className={star.stellarClass} src="/assets/map/star.svg" alt="" />
        <div>
          <h2>{object.name}</h2>
          <span>
            {stellarNames[star.stellarClass]} · [{object.x}, {object.y}]
          </span>
        </div>
        <button aria-label="Close map details" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="selection-body star-stats">
        {star.region && (
          <span className="star-region">
            <strong>{star.region.name}</strong>Ore ×{star.region.ore}
            <WikiLink topic="map" section="regional-development" />
          </span>
        )}
        <span>
          <strong>{star.planets}</strong>Planets
        </span>
        <span>
          <strong>{star.inhabited}</strong>Inhabited
        </span>
        <span>
          <strong>{star.asteroids}</strong>Asteroids
        </span>
      </div>
      <footer className="selection-actions">
        <button
          className="main-action"
          onClick={() => {
            onClose();
            map.setView([object.y, object.x], 4, {
              animate: map.getZoom() > 2 && !matchMedia("(prefers-reduced-motion: reduce)").matches,
            });
          }}
        >
          <Focus size={17} />
          View system
        </button>
      </footer>
    </>
  );
}

// Project a circular orbit at the same inclination used during sector generation.
// The actual integer coordinates are authoritative, including rounding at spawn.
export const Orbits = memo(function Orbits({
  objects,
  selected,
  showOrbits,
}: {
  objects: SpaceObject[];
  selected?: string;
  showOrbits: boolean;
}) {
  const systems = useMemo(() => {
    const groups = new Map<
      string,
      { center: SystemInfo; planets: SpaceObject[]; rocks: SpaceObject[] }
    >();
    for (const obj of objects) {
      const s = obj.system;
      if (!s) continue;
      if (!groups.has(s.id)) groups.set(s.id, { center: s, planets: [], rocks: [] });
      const group = groups.get(s.id)!;
      if (obj.type === "planet") group.planets.push(obj);
      if (obj.type === "asteroid") group.rocks.push(obj);
    }
    return [...groups.values()];
  }, [objects]);

  return (
    <>
      {systems.map(({ center, planets, rocks }) => {
        const { x, y, id, legacy } = center;
        const ring = (obj: SpaceObject) => Math.hypot(obj.x - x, (obj.y - y) / 0.8);
        const belt = !legacy && rocks.length > 0;
        if (!showOrbits && !belt) return null;
        const size = Math.max(14, ...planets.map(ring)) + 1;
        return (
          <SVGOverlay
            key={id + "-" + size}
            bounds={[
              [y - size, x - size],
              [y + size, x + size],
            ]}
            interactive={false}
            attributes={{
              viewBox: `${-size} ${-size} ${size * 2} ${size * 2}`,
              class: "orbit-overlay",
            }}
          >
            <g transform="scale(1 .8)" opacity={legacy ? 0.6 : 1}>
              {showOrbits &&
                planets.map((planet) => {
                  const r = ring(planet);
                  const highlighted = selected === planet.id || selected === id;
                  // Start each tracer relative to its planet, so even bodies with
                  // identical orbital radii have distinct, stable phases.
                  return (
                    <g key={planet.id} className="planet-orbit">
                      <circle
                        r={r}
                        fill="none"
                        vectorEffect="non-scaling-stroke"
                        stroke={highlighted ? "#ffbb7ab0" : "#b3d5eb42"}
                        strokeWidth="1"
                      />
                      <g className="orbit-tracer" style={{ animationDuration: 54 + r * 5 + "s" }}>
                        <g
                          transform={`rotate(35) translate(${planet.x - x} ${(y - planet.y) / 0.8})`}
                        >
                          <circle r=".11" fill="#ffedbc" />
                          <circle r=".22" fill="#ffdf8a33" />
                        </g>
                      </g>
                    </g>
                  );
                })}
              {belt && (
                <g fill="#e1c3a2">
                  {Array.from({ length: 160 }, (_, i) => {
                    const a = i * 2.399963 + x;
                    const r = 12 + 0.54 * Math.sin(i * 17 + y);
                    return (
                      <circle
                        key={i}
                        cx={r * Math.cos(a)}
                        cy={r * Math.sin(a)}
                        r={0.025 + (0.055 * (i % 7)) / 6}
                        opacity={0.17 + (0.38 * (i % 5)) / 4}
                      />
                    );
                  })}
                </g>
              )}
            </g>
          </SVGOverlay>
        );
      })}
    </>
  );
});

// At system scale, old sectors would otherwise stack dozens of unrelated orbits.
// Focus the group at the centre, retaining other stars as navigable landmarks.
// Tactical zoom always exposes every original target.
export function chartObjects(
  objects: SpaceObject[],
  zoom: number,
  center: { lat: number; lng: number },
  colonies: Set<string>,
) {
  if (zoom >= 5) return objects;
  const stars = objects.filter((o) => o.type === "star");
  if (zoom <= 2) return stars;
  const distance = (p: SpaceObject) => Math.hypot(p.x - center.lng, p.y - center.lat);
  const old = stars.filter((s) => s.star?.legacy);
  if (zoom === 3) {
    const shown = [...stars];
    for (const o of objects) {
      if (o.field?.rarity === 5) {
        shown.push(o);
        continue;
      }
      if (o.type !== "wormhole" && o.type !== "anomaly") continue;
      if (!shown.some((p) => Math.max(Math.abs(o.x - p.x), Math.abs(o.y - p.y)) < 8)) shown.push(o);
    }
    return shown;
  }
  if (!old.length) return objects;
  const centered = objects.find((o) => o.system?.legacy && distance(o) < 0.75);
  const closest = old.reduce((a, b) => (distance(a) < distance(b) ? a : b));
  const focus = centered?.system?.id ?? closest.id;
  return objects.filter((o) => {
    if (o.field?.rarity === 5 || o.type === "star" || o.type === "wormhole" || colonies.has(o.id))
      return true;
    if (o.system?.legacy) return o.system.id === focus;
    if (o.type === "anomaly") return !old.some((s) => Math.hypot(o.x - s.x, o.y - s.y) < 15);
    return true;
  });
}
