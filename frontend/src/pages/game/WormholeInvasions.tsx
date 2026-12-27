import { type Forecast, outcome, timeLeft } from "./conquest";
import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { MapPin, Swords, ArrowUp, ArrowDown } from "lucide-react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";

type ConquestInfo = Forecast & { initiatorName: string };

type WormholeItem = {
  id: string;
  name: string;
  x: number;
  y: number;
  threatLevel: number;
  isClosed: boolean;
  distance: number;
  conquest: ConquestInfo | null;
};

export default function WormholeInvasions() {
  const { selectedPlanet } = useGame();
  const [wormholes, setWormholes] = useState<WormholeItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "conquest" | "closed">("all");
  const [sortBy, setSortBy] = useState<"distance" | "threat" | "progress">("distance");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const fetchWormholes = async () => {
      try {
        setFailed(false);
        const url = selectedPlanet?.id
          ? `/map/wormholes?planetId=${selectedPlanet.id}`
          : `/map/wormholes`;
        const { data } = await api.get(url);
        if (!cancelled) setWormholes(data.data || []);
      } catch (err) {
        if (!cancelled) setFailed(true);
        console.error("Failed to fetch wormholes overview:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    setIsLoading(true);
    fetchWormholes();
    const poll = setInterval(fetchWormholes, 30000);
    return () => {
      clearInterval(poll);
      cancelled = true;
    };
  }, [selectedPlanet?.id]);

  // Statistics
  const totalCount = wormholes.length;
  const activeCount = wormholes.filter((w) => !w.isClosed).length;
  const conquestCount = wormholes.filter((w) => w.conquest !== null).length;
  const closedCount = wormholes.filter((w) => w.isClosed).length;

  const filteredAndSortedWormholes = useMemo(() => {
    let result = [...wormholes];

    // Filter
    if (filterStatus === "active") {
      result = result.filter((w) => !w.isClosed);
    } else if (filterStatus === "conquest") {
      result = result.filter((w) => w.conquest !== null);
    } else if (filterStatus === "closed") {
      result = result.filter((w) => w.isClosed);
    }

    // Sort
    result.sort((a, b) => {
      let valA = 0;
      let valB = 0;

      if (sortBy === "distance") {
        valA = a.distance;
        valB = b.distance;
      } else if (sortBy === "threat") {
        valA = a.threatLevel;
        valB = b.threatLevel;
      } else if (sortBy === "progress") {
        valA = a.conquest ? a.conquest.progress : -1;
        valB = b.conquest ? b.conquest.progress : -1;
      }

      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });

    return result;
  }, [wormholes, filterStatus, sortBy, sortOrder]);

  const toggleSortOrder = () => {
    setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
  };

  return (
    <div className="command breaches">
      <header className="page-title">
        <h1>Wormholes</h1>
        {selectedPlanet && <span>Distance from {selectedPlanet.name}</span>}
      </header>
      <div className="tools">
        <div className="switches filters">
          {(
            [
              ["all", "All", totalCount],
              ["active", "Open", activeCount],
              ["conquest", "Conquest", conquestCount],
              ["closed", "Closed", closedCount],
            ] as const
          ).map(([key, label, count]) => (
            <button key={key} aria-pressed={filterStatus === key} onClick={() => setFilterStatus(key)}>
              {label} <small>{count}</small>
            </button>
          ))}
        </div>
        <div className="sort">
          <select
            aria-label="Sort wormholes"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          >
            <option value="distance">Distance</option>
            <option value="threat">Threat</option>
            <option value="progress">Conquest progress</option>
          </select>
          <button aria-label="Reverse sort" onClick={toggleSortOrder}>
            {sortOrder === "asc" ? <ArrowUp /> : <ArrowDown />}
          </button>
        </div>
      </div>
      <section className="well rifts">
        {isLoading || failed || !filteredAndSortedWormholes.length ? (
          <p className="empty">
            {isLoading
              ? "Scanning…"
              : failed
                ? "Couldn’t load wormholes."
                : "No wormholes match this filter."}
          </p>
        ) : (
          filteredAndSortedWormholes.map((w) => {
            const c = !w.isClosed && w.conquest;
            return (
              <article key={w.id} className="rift" data-closed={w.isClosed}>
                <div className="rift-id">
                  <img src="/assets/map/wormhole.svg" alt="" />
                  <div>
                    <h2>{w.name}</h2>
                    <small>
                      [{w.x}, {w.y}] · {w.distance} ly
                    </small>
                  </div>
                </div>
                <div className="danger" data-high={w.threatLevel >= 4}>
                  <small>Threat {w.threatLevel}/5</small>
                  <span>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <i key={i} data-lit={i <= w.threatLevel} />
                    ))}
                  </span>
                </div>
                <div className="rift-state">
                  {c ? (
                    <>
                      <Link to={"/conquest/" + w.id}>
                        <Swords /> Conquest · {c.progress}%
                      </Link>
                      <progress aria-label="Conquest progress" max="100" value={c.progress} />
                      <small>
                        {c.initiatorName} · {c.totalHoldingPopulation} pop.
                      </small>
                      <small>
                        {outcome(c, true)} · Est. {timeLeft(c.resolutionAt, now)}
                      </small>
                    </>
                  ) : w.isClosed ? (
                    "Closed"
                  ) : (
                    "Open"
                  )}
                </div>
                <Link className="control" to={`/map?x=${w.x}&y=${w.y}`}>
                  <MapPin /> View map
                </Link>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
