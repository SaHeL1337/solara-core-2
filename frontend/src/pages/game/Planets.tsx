import WikiLink from "@/wiki/WikiLink";
import { planetImage } from "@/lib/planets";
import { useState, useMemo } from "react";
import { useGame, Tag } from "@/context/GameContext";
import { formatNumber } from "@/lib/utils";
import api from "@/lib/api";
import { Link } from "react-router-dom";
import {
  Search,
  Check,
  ArrowDown,
  ArrowUp,
  LayoutGrid,
  List,
  Tag as TagIcon,
  MapPin,
  Layers,
  Wrench,
  ShieldAlert,
} from "lucide-react";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";

const BUILDING_NAMES: Record<string, string> = {
  TITANIUM_MINE: "Titanium Mine",
  SILICATE_MINE: "Silicate Mine",
  ISOTOPE_COLLECTOR: "Isotope Collector",
  SHIPYARD: "Shipyard",
  SHIELD_GENERATOR: "Shield Generator",
  HOUSING_BLOCK: "Housing Block",
  GOVERNMENT_BUILDING: "Government Building",
  STORAGE: "Storage",
  TRADING_HUB: "Trading Hub",
};

type SortField = "name" | "x" | "status" | "titanium";
type SortDir = "asc" | "desc";

export default function Planets() {
  const { user, selectedPlanet, selectPlanet, refreshUser } = useGame();

  // Planets view states
  const [search, setSearch] = useState("");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [filterTagId, setFilterTagId] = useState<string>("all");
  const [activePlanetForTags, setActivePlanetForTags] = useState<string | null>(null);

  const planets = useMemo(() => {
    if (!user?.planets) return [];

    let filtered = user.planets;
    if (filterTagId !== "all") {
      filtered = filtered.filter((p) => p.tags?.some((t) => t.id === filterTagId));
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (p) => p.name.toLowerCase().includes(q) || `${p.x},${p.y}`.includes(q.replace(/\s/g, "")),
      );
    }

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "name":
          cmp = a.name.localeCompare(b.name);
          break;
        case "x":
          cmp = a.x - b.x || a.y - b.y;
          break;
        case "status":
          const aSiege = a.conquest?.isActive ? 1 : 0;
          const bSiege = b.conquest?.isActive ? 1 : 0;
          cmp = aSiege - bSiege;
          break;
        case "titanium":
          cmp = a.titanium + a.silicate + a.isotope - (b.titanium + b.silicate + b.isotope);
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [user?.planets, search, sortField, sortDir, filterTagId]);

  const toggleTagOnPlanet = async (planetId: string, tag: Tag, isAttached: boolean) => {
    try {
      if (isAttached) {
        await api.delete(`/tags/planets/${planetId}/tags/${tag.id}`);
      } else {
        await api.post(`/tags/planets/${planetId}/tags/${tag.id}`);
      }
      await refreshUser();
    } catch (err: any) {
      console.error(err);
    }
  };

  if (!user) {
    return <div className="p-4 text-muted-foreground">Loading...</div>;
  }

  const userTags = user.tags || [];
  const userTemplates = user.templates || [];

  return (
    <div className="command colonies">
      <header className="page-title">
        <h1>Planets<WikiLink topic="management"/></h1>
        <nav>
          <Link to="/templates">
            <Layers /> Templates
          </Link>
          <Link to="/tags">
            <TagIcon /> Tags
          </Link>
        </nav>
      </header>
      <div className="tools">
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search planets"
            placeholder="Name or coordinates"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {userTags.length > 0 && (
          <select
            aria-label="Filter by tag"
            value={filterTagId}
            onChange={(e) => setFilterTagId(e.target.value)}
          >
            <option value="all">All tags</option>
            {userTags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        <div className="sort">
          <select
            aria-label="Sort planets"
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SortField)}
          >
            <option value="name">Name</option>
            <option value="x">Coordinates</option>
            <option value="status">Siege status</option>
            <option value="titanium">Resources</option>
          </select>
          <button
            aria-label="Reverse sort"
            onClick={() => setSortDir(sortDir === "asc" ? "desc" : "asc")}
          >
            {sortDir === "asc" ? <ArrowUp /> : <ArrowDown />}
          </button>
        </div>
        <div className="switches">
          {(["grid", "list"] as const).map((mode) => (
            <button
              key={mode}
              aria-label={mode + " view"}
              aria-pressed={mode === viewMode}
              onClick={() => setViewMode(mode)}
            >
              {mode === "grid" ? <LayoutGrid /> : <List />}
            </button>
          ))}
        </div>
      </div>
      {!planets.length && <p className="well empty">No matching planets</p>}
      <div className={"colonies-" + viewMode}>
        {planets.map((planet) => {
          const current = selectedPlanet?.id === planet.id;
          const editing = activePlanetForTags === planet.id;
          const template = userTemplates.find(
            (t) => t.tagId && planet.tags?.some((tag) => tag.id === t.tagId),
          );
          return (
            <article className="well world" key={planet.id} data-current={current}>
              <button
                className="world-title"
                onClick={() => selectPlanet(planet.id)}
                aria-pressed={current}
              >
                <img src={planetImage(planet.planetType)} alt="" />
                <span>
                  <strong>{planet.name}</strong>
                  <small>
                    [{planet.x}, {planet.y}]
                  </small>
                </span>
                {current ? (
                  <span className="selected-world">
                    <Check /> Active
                  </span>
                ) : (
                  <span>Activate</span>
                )}
              </button>
              <div className="stores">
                {(
                  [
                    ["titanium", TitaniumIcon],
                    ["silicate", SilicateIcon],
                    ["isotope", IsotopeIcon],
                  ] as const
                ).map(([key, Icon]) => (
                  <div key={key} className={key}>
                    <span>
                      <Icon />
                      {key}
                    </span>
                    <meter
                      aria-label={key + " storage"}
                      value={planet[key]}
                      max={planet.storageCapacity || 1}
                    />
                    <strong className={planet[key] >= planet.storageCapacity ? "warn" : ""}>
                      {formatNumber(Math.floor(planet[key]))}
                    </strong>
                  </div>
                ))}
                <small>
                  <span>
                    Population {formatNumber(planet.population)} /{" "}
                    {formatNumber(planet.populationCapacity)}
                  </span>
                  <span>Storage {formatNumber(planet.storageCapacity)}</span>
                </small>
              </div>
              <div className="world-info">
                {planet.conquest?.isActive && (
                  <Link className="warn" to={"/conquest/" + planet.id}>
                    <ShieldAlert /> Under siege · {planet.conquest.progress}%
                  </Link>
                )}
                {!!planet.queue?.length && (
                  <details>
                    <summary>
                      <Wrench />{" "}
                      {BUILDING_NAMES[planet.queue[0].buildingType] || planet.queue[0].buildingType} ·
                      Lv. {planet.queue[0].targetLevel}{" "}
                      {planet.queue.length > 1 && " +" + (planet.queue.length - 1)}
                    </summary>
                    {planet.queue.slice(1).map((q) => (
                      <small key={q.id}>
                        {BUILDING_NAMES[q.buildingType] || q.buildingType} · Lv. {q.targetLevel}
                      </small>
                    ))}
                  </details>
                )}
                {template && (
                  <Link to="/templates">
                    <Layers />
                    {template.name}
                  </Link>
                )}
                {planet.tags?.map((t) => (
                  <span key={t.id} style={{ color: t.color }}>
                    {t.name}
                  </span>
                ))}
              </div>
              <footer>
                <button
                  aria-expanded={editing}
                  onClick={() => setActivePlanetForTags(editing ? null : planet.id)}
                >
                  <TagIcon /> {editing ? "Done" : "Edit tags"}
                </button>
                <Link to={`/map?x=${planet.x}&y=${planet.y}`}>
                  <MapPin /> Map
                </Link>
              </footer>
              {editing && (
                <div className="tag-picker">
                  {!userTags.length && <Link to="/tags">Create a tag</Link>}
                  {userTags.map((t) => {
                    const attached = planet.tags?.some((tag) => tag.id === t.id) ?? false;
                    return (
                      <label key={t.id}>
                        <input
                          type="checkbox"
                          checked={attached}
                          onChange={() => toggleTagOnPlanet(planet.id, t, attached)}
                        />
                        {t.name}
                      </label>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
