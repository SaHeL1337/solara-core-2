import { grades } from "./Mining";
type OreFilter = { kind: string; grade: number; quiet: boolean; safe: boolean };
const allFields: OreFilter = { kind: "", grade: 0, quiet: false, safe: false };
import WikiLink from "@/wiki/WikiLink";
import { ownership, ownershipLabels, type Ownership } from "@/lib/planets";
import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useRifts } from "./RiftStatus";
import { Circle, CircleMarker, MapContainer, useMap, useMapEvents } from "react-leaflet";
import { LocateFixed, Minus, Plus, Swords, Pickaxe, Layers, Crosshair } from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { MapDetailPanel, type SpaceObject, type MapHangar } from "./MapContextMenu";
import { MapMarker, OwnershipMark } from "./MapMarker";
import { MapSelection } from "./MapSelection";
import { FlightPath, FlightPaths, type Movement } from "./FlightPaths";
import { Orbits, StarDetails, chartObjects } from "./SolarSystem";
import { fitGalaxy, GalaxyDust } from "./GalaxyDust";
import "./sector.css";

const MAX_ZOOM = 6;

const keyItems = [
  ["star", "Star system"],
  ["planet_1", "Planet"],
  ["asteroid", "Asteroid field"],
  ["signal", "Unknown signal"],
  ["pirate", "Pirates · 1–9 Fighters"],
  ["pirate-base", "Pirates · 10–99 Fighters"],
  ["pirate-fortress", "Pirates · 100+ Fighters"],
  ["wreck", "Salvage"],
  ["wormhole", "Wormhole"],
  ["black_hole", "Black hole"],
];

function MapControls({
  systems,
  filter,
  change,
  inventory,
}: {
  systems: number;
  filter: OreFilter;
  change: (filter: OreFilter) => void;
  inventory?: MapHangar;
}) {
  const map = useMap();
  const { selectedPlanet } = useGame();
  const [zoom, setZoom] = useState(map.getZoom());
  const [center, setCenter] = useState(map.getCenter());
  const [ore, setOre] = useState(false);
  const [legend, setLegend] = useState(false);
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tools.current) return;
    L.DomEvent.disableClickPropagation(tools.current);
    L.DomEvent.disableScrollPropagation(tools.current);
  }, []);
  useMapEvents({
    zoomend: () => setZoom(map.getZoom()),
    moveend: () => setCenter(map.getCenter()),
    click: () => {
      setLegend(false);
      setOre(false);
    },
  });
  return (
    <div className="sector-hud" ref={tools}>
      <div className="position-readout" role="group" aria-label="Map center and ships at home">
        <span className="zoom-label">
          {zoom <= 2 ? "Galaxy" : zoom === 3 ? "Sector" : zoom === 4 ? "Systems" : "Tactical"}
        </span>
        <Crosshair size={16} />{" "}
        <strong>
          {Math.round(center.lng)}, {Math.round(center.lat)}
        </strong>
        {zoom <= 2 && (
          <span>
            {systems} {systems === 1 ? "system" : "systems"}
          </span>
        )}
        {inventory && (
          <>
            <span>
              <Pickaxe size={15} aria-hidden />
              {(inventory.counts.MINER || 0) + (inventory.counts.EXCAVATOR || 0)} miners
              <span className="sr-only"> at home</span>
            </span>
            <span>
              <Swords size={15} aria-hidden />
              {inventory.counts.FIGHTER || 0} fighters<span className="sr-only"> at home</span>
            </span>
          </>
        )}
      </div>
      <div className="map-tools">
        {zoom > 2 && (
          <button
            title="Mining filters"
            aria-label="Mining filters"
            aria-expanded={ore || !!(filter.grade || filter.kind || filter.quiet || filter.safe)}
            onClick={() => {
              setOre(!ore);
              setLegend(false);
            }}
          >
            <Pickaxe size={19} />
          </button>
        )}
        <button
          title="Map key"
          aria-label="Map key"
          aria-expanded={legend}
          onClick={() => {
            setOre(false);
            setLegend(!legend);
          }}
        >
          <Layers size={19} />
        </button>
        <button
          title="Center on active planet"
          aria-label="Center on active planet"
          disabled={!selectedPlanet}
          onClick={() => {
            if (selectedPlanet) map.setView([selectedPlanet.y, selectedPlanet.x], 4);
          }}
        >
          <LocateFixed size={20} />
        </button>
        <button
          title="Zoom in"
          aria-label="Zoom in"
          disabled={zoom >= map.getMaxZoom()}
          onClick={() => map.zoomIn()}
        >
          <Plus size={20} />
        </button>
        <button
          title="Zoom out"
          aria-label="Zoom out"
          disabled={zoom <= map.getMinZoom()}
          onClick={() => map.zoomOut()}
        >
          <Minus size={20} />
        </button>
      </div>
      {ore && zoom > 2 && (
        <div className="map-key ore-filter">
          <strong>Mining filters</strong>
          <select
            aria-label="Composition"
            value={filter.kind}
            onChange={(e) => change({ ...filter, kind: e.target.value })}
          >
            <option value="">All compositions</option>
            {["Metallic", "Crystalline", "Radioactive", "Mixed", "Ancient"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            aria-label="Minimum rarity"
            value={filter.grade}
            onChange={(e) => change({ ...filter, grade: +e.target.value })}
          >
            {grades.map((g, i) => (
              <option key={g} value={i}>
                {i ? g + (i < 5 ? " or better" : " belts") : "All rarities"}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={filter.quiet}
              onChange={() => change({ ...filter, quiet: !filter.quiet })}
            />
            No fleets present
          </label>
          <label>
            <input
              type="checkbox"
              checked={filter.safe}
              onChange={() => change({ ...filter, safe: !filter.safe })}
            />
            At least 5 min left
          </label>
          <button onClick={() => change(allFields)}>Clear filters</button>
        </div>
      )}
      {legend && (
        <div className="map-key">
          <WikiLink topic="map" label="Galaxy map guide" />
          {zoom <= 2 ? (
            <>
              <div>
                <i className="owned-key">◆</i>Your system
              </div>
              <div>
                <i className="atlas-key warm" />
                Inhabited system
              </div>
              <div>
                <i className="atlas-key" />
                Uninhabited system
              </div>
            </>
          ) : (
            <>
              {keyItems.map(([art, label]) => (
                <div key={art}>
                  <img src={`/assets/map/${art}.svg`} width="31" alt="" />
                  {label}
                </div>
              ))}
              {(Object.keys(ownershipLabels) as Ownership[]).map((state) => (
                <div key={state}>
                  <OwnershipMark state={state} />
                  {ownershipLabels[state]}
                </div>
              ))}
              <div>
                <i className="owned-key">◆</i>Your system
              </div>
              <div>
                <span style={{ color: "#ff778d" }}>● ┄</span> Incoming raid
              </div>
              <div>
                <i className="threat-mark">!</i>High threat
              </div>
              <div>
                <i className="siege-ring" />
                Under conquest
              </div>
              <div>
                <i className="mining-dot" />
                Mining
              </div>
              <div>
                <i className="scan-wave" />
                Scanning
              </div>
              <div>
                <i className="scan-badge success">✓</i>Successful scan
              </div>
              <div>
                <i className="scan-badge stale">◷</i>Old intelligence
              </div>
              <div>
                <i className="scan-badge failed">×</i>Failed scan
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

class SpaceGrid extends L.GridLayer {
  createTile() {
    return L.DomUtil.create("div", "sector-grid");
  }
}

function SpaceGridLayer() {
  const map = useMap();
  useEffect(() => {
    const layer = new SpaceGrid({ tileSize: 256 }).addTo(map);
    return () => {
      map.removeLayer(layer);
    };
  }, [map]);
  return null;
}

function MapDataFetcher({
  setZoom,
  setCenter,
  setMapObjects,
  intelTarget,
  setLoadingMap,
  refreshTrigger,
}: {
  setZoom: (z: number) => void;
  setCenter: (p: L.LatLng) => void;
  setMapObjects: (objects: SpaceObject[]) => void;
  intelTarget: string | null;
  setLoadingMap: (loading: boolean) => void;
  refreshTrigger: number;
}) {
  const map = useMap();
  const chart = useRef<SpaceObject[] | undefined>(undefined);
  useEffect(() => {
    let latest = 0;
    let retry: number | undefined;
    let retried = false;
    const retryOnce = () => {
      if (retried) return;
      retried = true;
      retry = window.setTimeout(() => void load(), 1200);
    };
    const load = async (event?: L.LeafletEvent) => {
      const request = ++latest;
      setZoom(map.getZoom());
      setCenter(map.getCenter());
      const bounds = map.getBounds();
      const view = map.getZoom() <= 2 ? "atlas" : map.getZoom() === 3 ? "galaxy" : "system";
      if (view !== "atlas") chart.current = undefined;
      if (chart.current && event) {
        setLoadingMap(false);
        return;
      }
      const minX = Math.floor(bounds.getWest() - 16),
        maxX = Math.ceil(bounds.getEast() + 16);
      const minY = Math.floor(bounds.getSouth() - 16),
        maxY = Math.ceil(bounds.getNorth() + 16);
      setLoadingMap(true);
      try {
        const { data } = await api.get(
          `/map/objects?minX=${minX}&maxX=${maxX}&minY=${minY}&maxY=${maxY}&view=${view}`,
        );
        if (request !== latest) return;
        const objects: SpaceObject[] = data.data;
        setMapObjects(objects);
        if (intelTarget && view === "system" && !objects.some((o) => o.id === intelTarget))
          retryOnce();
        if (view === "atlas") {
          const first = !chart.current;
          chart.current = objects;
          if (first) fitGalaxy(map, objects);
        }
      } catch (error) {
        if (request === latest) {
          console.error("Failed to fetch map chunk", error);
          retryOnce();
        }
      } finally {
        if (request === latest) setLoadingMap(false);
      }
    };
    // Keep ownership current even if the player leaves the same sector open.
    const poll = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    map.on("moveend", load);
    const resize = () => {
      if (chart.current) fitGalaxy(map, chart.current);
    };
    map.on("resize", resize);
    load();
    return () => {
      latest++;
      window.clearInterval(poll);
      window.clearTimeout(retry);
      map.off("moveend", load);
      map.off("resize", resize);
    };
  }, [map, refreshTrigger, setZoom, setMapObjects, setLoadingMap, setCenter, intelTarget]);
  return null;
}

// Keep the viewport between visits, but let explicit coordinate links take priority.
type View = { center: [number, number]; zoom: number };
const views = new Map<string, View>();

function Viewport({ initial, planetId }: { initial: View; planetId: string }) {
  const map = useMapEvents({
    moveend: () => {
      const { lat, lng } = map.getCenter();
      views.set(planetId, { center: [lat, lng], zoom: map.getZoom() });
    },
  });
  useEffect(() => {
    map.setView(initial.center, initial.zoom, { animate: false });
  }, [initial, map]);
  return null;
}

export default function GalaxyMap() {
  const [mapObjects, setMapObjects] = useState<SpaceObject[]>([]);
  const [loadingMap, setLoadingMap] = useState(false);
  const { selectedPlanet, user } = useGame();
  const colonies = useMemo(
    () => new Set(user?.planets.map((planet) => planet.id)),
    [user?.planets],
  );

  const searchParams = new URLSearchParams(window.location.search);
  const paramX = searchParams.get("x");
  const paramY = searchParams.get("y");

  const planetId = selectedPlanet?.id ?? "";
  const initial = useMemo<View>(() => {
    if (paramX !== null && paramY !== null && Number.isFinite(+paramX) && Number.isFinite(+paramY))
      return { center: [+paramY, +paramX], zoom: 5 };
    return (
      views.get(planetId) ?? { center: [selectedPlanet?.y ?? 0, selectedPlanet?.x ?? 0], zoom: 4 }
    );
  }, [planetId, selectedPlanet?.y, selectedPlanet?.x, paramX, paramY]);
  const [zoom, setZoom] = useState(initial.zoom);
  const [center, setCenter] = useState(() => L.latLng(initial.center));
  const [inventory, setInventory] = useState<MapHangar>();
  const [shipError, setShipError] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [selectedObject, setSelectedObject] = useState<SpaceObject | null>(null);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [pendingMining, setPendingMining] = useState(new Set<string>());
  const [dispatchVersion, setDispatchVersion] = useState(0);
  const [filter, setFilter] = useState(allFields);
  const activeMiningTargets = new Set(
    movements
      .filter((m) => m.missionType === "MINE" && m.status !== "RETURNING")
      .map((m) => m.targetId),
  );
  const activeScanTargets = new Set(
    movements
      .filter((m) => m.missionType === "SCAN" && ["EN_ROUTE", "OPERATING"].includes(m.status))
      .map((m) => m.targetId),
  );
  const visible = useMemo(
    () =>
      chartObjects(mapObjects, zoom, center, colonies).filter(
        ({ field: f }) =>
          !f ||
          ((!filter.kind || filter.kind === f.composition) &&
            f.rarity >= filter.grade &&
            (!filter.quiet || (!f.depletedAt && !f.fleets)) &&
            (!filter.safe ||
              (!f.depletedAt &&
                Math.min(
                  f.depletion ?? Infinity,
                  f.expiresAt ? Date.parse(f.expiresAt) : Infinity,
                ) >=
                  Date.now() + 300000))),
      ),
    [mapObjects, zoom, center, colonies, filter],
  );
  // Reserve space beneath stars for names. Dense pre-upgrade sectors may have a
  // planet or rock there already, in which case the tooltip still carries the name.
  const labelledStars = useMemo(() => {
    const labels = new Set<string>();
    if (zoom <= 2) return labels;
    const scale = 2 ** zoom;
    for (const star of visible.filter((obj) => obj.star)) {
      const offset = star.star?.legacy
        ? [0, 0, 0, 26, 26, 32, 48][zoom]
        : [0, 0, 0, 30, 42, 58, 78][zoom];
      const blocked = visible.some(
        (other) =>
          other.id !== star.id &&
          Math.abs((other.x - star.x) * scale) < (zoom === 6 ? 96 : 62) &&
          Math.abs((star.y - other.y) * scale - offset) < (zoom === 6 ? 54 : zoom === 5 ? 38 : 29),
      );
      if (!blocked) labels.add(star.id);
    }
    return labels;
  }, [visible, zoom]);
  const { state: rifts, now: riftTime } = useRifts();
  const operation = rifts?.data.find((w) => w.id === selectedObject?.id);
  const active =
    selectedObject?.wormhole && rifts && !operation
      ? null
      : selectedObject &&
        (mapObjects.find((o) => o.id === selectedObject.id) ??
          (selectedObject.site ? null : selectedObject));
  useEffect(() => setSelectedObject(null), [initial, zoom]);
  const intelTarget = searchParams.get("intel") ?? searchParams.get("field");
  const openedIntel = useRef<string | null>(null);
  useEffect(() => {
    const target = mapObjects.find(
      (o) => o.id === intelTarget && ["planet", "asteroid", "site", "anomaly"].includes(o.type),
    );
    if (target && openedIntel.current !== target.id) {
      openedIntel.current = target.id;
      setSelectedObject(target);
    }
  }, [mapObjects, intelTarget]);

  useEffect(() => {
    if (!planetId) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const { data } = await api.get("/ships/ships?planetId=" + planetId, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const { current, available, mining } = data.data;
        setInventory({
          planetId,
          available,
          mining,
          counts: Object.fromEntries(
            current.map((s: { type: string; count: number }) => [s.type, s.count]),
          ),
        });
        setShipError(false);
      } catch {
        if (!controller.signal.aborted) {
          setShipError(true);
          setInventory(undefined);
        }
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 10000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [planetId, dispatchVersion, refreshTrigger]);
  const home = inventory?.planetId === planetId ? inventory : undefined;

  // Share one movement snapshot between the map, the activity list and the routes.
  const previous = useRef<Movement[]>([]);
  const movementVersion = useRef("initial");
  useEffect(() => {
    let cancelled = false;
    let timer: number;
    const fetchMovements = async () => {
      try {
        const { data } = await api.get("/fleet/movements", {
          params: { version: movementVersion.current },
        });
        if (cancelled || !data.data) return;
        movementVersion.current = data.version;
        const list: Movement[] = Array.isArray(data.data) ? data.data : data.data.active || [];
        const statuses = new Map(list.map((m) => [m.id, m.status]));
        if (previous.current.some((m) => statuses.get(m.id) !== m.status))
          setRefreshTrigger((v) => v + 1);
        previous.current = list;
        setMovements(list);
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) timer = window.setTimeout(fetchMovements, selectedObject ? 2000 : 5000);
      }
    };
    fetchMovements();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [dispatchVersion, !!selectedObject]);

  const preview =
    active &&
    active.type !== "star" &&
    active.id !== planetId &&
    !(
      zoom >= 4 &&
      movements.some(
        (m) => m.originId === planetId && m.targetId === active.id && m.status !== "HOLDING",
      )
    );

  const handleObjectClick = useCallback((obj: SpaceObject) => {
    setSelectedObject(obj);
  }, []);

  const handleClosePanel = useCallback(() => {
    setSelectedObject(null);
  }, []);

  return (
    <div className="flex-1 w-full relative bg-inset h-full overflow-hidden">
      {/* Map area — always full width */}
      <div className="w-full h-full relative">
        <MapContainer
          crs={L.CRS.Simple}
          center={initial.center}
          zoom={initial.zoom}
          minZoom={-5}
          maxZoom={MAX_ZOOM}
          // @ts-ignore Let Leaflet options pass through
          zoomControl={false}
          className="h-full w-full outline-none z-0"
          style={{ backgroundColor: "var(--inset)", cursor: "grab" }}
        >
          <Viewport initial={initial} planetId={planetId} />
          {zoom >= 4 && (
            <Orbits objects={visible} selected={active?.id} showOrbits={zoom === MAX_ZOOM} />
          )}
          {operation && operation.radius > 0 && (
            <>
              <Circle
                center={[operation.y, operation.x]}
                radius={operation.radius}
                interactive={false}
                pathOptions={{
                  color: "#ff778d",
                  opacity: 0.7,
                  dashArray: "6 6",
                  weight: 1.5,
                  fillOpacity: 0.055,
                }}
              />
              {visible
                .filter(
                  (p) =>
                    p.type === "planet" &&
                    Math.hypot(p.x - operation.x, p.y - operation.y) <= operation.radius,
                )
                .map((p) => (
                  <CircleMarker
                    key={p.id}
                    center={[p.y, p.x]}
                    radius={zoom * 3.5}
                    interactive={false}
                    pathOptions={{ color: "#ff778d", weight: 1, fill: false }}
                  />
                ))}
            </>
          )}
          {zoom > 2 &&
            rifts?.data.flatMap((w) =>
              w.raids
                .filter((r) => r.mine || w.id === operation?.id)
                .map((r) => (
                  <FlightPath
                    key={r.id}
                    hostile
                    origin={w}
                    target={r.target}
                    progress={Math.max(
                      0,
                      Math.min(
                        1,
                        (riftTime - Date.parse(r.launchedAt)) /
                          (Date.parse(r.arrivesAt) - Date.parse(r.launchedAt)),
                      ),
                    )}
                  />
                )),
            )}
          {zoom >= 4 && <FlightPaths movements={movements} />}
          {preview && selectedPlanet && <FlightPath origin={selectedPlanet} target={active} />}
          <MapDataFetcher
            setZoom={setZoom}
            setCenter={setCenter}
            intelTarget={intelTarget}
            setMapObjects={setMapObjects}
            setLoadingMap={setLoadingMap}
            refreshTrigger={refreshTrigger + dispatchVersion}
          />
          {zoom <= 2 ? <GalaxyDust stars={visible} /> : <SpaceGridLayer />}
          <MapControls
            systems={visible.length}
            filter={filter}
            change={setFilter}
            inventory={home}
          />
          {loadingMap && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-1000 bg-inset/80 text-foreground px-4 py-2 rounded-full text-sm border border-border pointer-events-none">
              Scanning Sector...
            </div>
          )}

          {visible.map((obj) => (
            <MapMarker
              key={obj.id}
              object={obj}
              origin={selectedPlanet}
              zoom={zoom}
              control={obj.type === "planet" ? ownership(obj.owner, user?.id) : undefined}
              labelStar={labelledStars.has(obj.id)}
              selected={obj.id === selectedObject?.id}
              mining={activeMiningTargets.has(obj.id)}
              scanning={activeScanTargets.has(obj.id)}
              onSelect={handleObjectClick}
            />
          ))}
          {active && (
            <MapSelection key={active.id} object={active} onClose={handleClosePanel}>
              {active.type === "star" ? (
                <StarDetails object={active} onClose={handleClosePanel} />
              ) : (
                <MapDetailPanel
                  inventory={home}
                  shipError={shipError}
                  operation={operation}
                  object={active}
                  onClose={handleClosePanel}
                  movements={movements.filter(
                    (m) => m.targetId === active.id || m.originId === active.id,
                  )}
                  refreshTrigger={refreshTrigger + dispatchVersion}
                  miningBusy={pendingMining.has(active.id)}
                  setMiningBusy={(busy) => setPendingMining((prev) => {
                    const next = new Set(prev);
                    if (busy) next.add(active.id);
                    else next.delete(active.id);
                    return next;
                  })}
                  onDispatched={() => {
                    setInventory(undefined);
                    setDispatchVersion((v) => v + 1);
                  }}
                />
              )}
            </MapSelection>
          )}
        </MapContainer>
      </div>
    </div>
  );
}
