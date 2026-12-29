import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { materials } from "@/components/game/Orders";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { duration, formatNumber as fmt, formatTime } from "@/lib/utils";
import { BuildingProgression } from "@/pages/game/BuildingProgression";

type Research = { id: string; name: string };
type Reference = {
  type: string;
  name: string;
  maxLevel: number;
  governmentDiscounts: number[];
  requirements: Research[];
  metrics: { label: string; values: number[]; personal?: number[]; percent?: boolean }[];
  rows: { level: number; cost: Record<string, number>; seconds: number }[];
  hulls: {
    name: string;
    minimum: number;
    classes: string[] | null;
    requirements: Research[];
    seconds: (number | null)[];
  }[];
};

export function useReference(type?: string) {
  const { selectedPlanet, user } = useGame();
  const level = type ? (selectedPlanet?.buildingLevels?.[type] ?? 0) : 0;
  const [data, setData] = useState<Reference>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const researchCount = user?.researchedNodes?.length;
  useEffect(() => {
    if (!type) return;
    const controller = new AbortController();
    setError(false);
    api
      .get<Reference>("/buildings/reference/" + type, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setData(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [type, retry, researchCount]);
  const status = error ? (
    <p role="alert">
      Couldn’t load building data.{" "}
      <button className="control" onClick={() => setRetry((n) => n + 1)}>
        Try again
      </button>
    </p>
  ) : (
    <p role="status">Loading levels…</p>
  );
  return { data, level, planet: selectedPlanet, status };
}

function Requirements({ items }: { items: Research[] }) {
  return (
    <>
      {items.map((req, i) => (
        <span key={req.id}>
          {i > 0 && ", "}
          <Link to="/techtree" state={{ reviewNodeId: req.id }}>
            {req.name}
          </Link>
        </span>
      ))}
    </>
  );
}
export function Stages({ data, level }: { data: Reference; level: number }) {
  return (
    <>
      <BuildingProgression
        type={data.type}
        name={data.name}
        level={level}
        maxLevel={data.maxLevel}
      />
      {data.requirements.length > 0 && (
        <p className="wiki-requires">
          <strong>Requires </strong>
          <Requirements items={data.requirements} />
        </p>
      )}
    </>
  );
}

function ShipTime({ times, level }: { times: (number | null)[]; level: number }) {
  const now = times[level],
    previous = times[level - 1];
  if (now === null) return <>—</>;
  return (
    <>
      {formatTime(now)}
      {previous !== null && previous > now && <small>−{formatTime(previous - now)}</small>}
    </>
  );
}

function BuildTime({ seconds, reduction }: { seconds: number; reduction: number }) {
  // The order service rounds up to whole seconds after applying tenths of a percent.
  const adjusted = Math.ceil((seconds * (1000 - Math.round(reduction * 10))) / 1000);
  return (
    <td
      className="level-price"
      title={"Base " + formatTime(seconds) + " · Build time " + formatTime(adjusted)}
    >
      {duration(adjusted)}
    </td>
  );
}

export function LevelTable({ data, level }: { data: Reference; level: number }) {
  const [bonus, setBonus] = useState(false);
  const [costs, setCosts] = useState(false);
  const [ship, setShip] = useState(0);
  const [preview, setPreview] = useState<number>();
  const frame = useRef<HTMLDivElement>(null);
  const hull = data.hulls[ship];
  const hasEffects = !!hull || !!data.metrics.length;
  const prices = materials.filter(([key]) => data.rows.some((r) => r.cost[key] > 0));
  const { selectedPlanet } = useGame();
  const isGovernment = data.type === "GOVERNMENT_BUILDING";
  const local = selectedPlanet?.buildingLevels?.GOVERNMENT_BUILDING ?? 0;
  const government = preview ?? local;
  // Captured or older colonies can have a different starting allowance.
  const capacity =
    data.type === "HOUSING_BLOCK"
      ? selectedPlanet?.populationCapacity
      : data.type === "STORAGE"
        ? selectedPlanet?.storageCapacity
        : undefined;
  function jump() {
    const row = frame.current?.querySelector<HTMLElement>("tr[aria-current]");
    if (row && frame.current)
      frame.current.scrollTop = row.offsetTop - (frame.current.clientHeight - row.offsetHeight) / 2;
  }
  return (
    <div className="wiki-levels" data-view={!hasEffects ? "all" : costs ? "costs" : "effects"}>
      <div className="level-tools">
        {hasEffects && (
          <div className="level-tabs">
            <button aria-pressed={!costs} onClick={() => setCosts(false)}>
              Effects
            </button>
            <button aria-pressed={costs} onClick={() => setCosts(true)}>
              Costs
            </button>
          </div>
        )}
        {data.metrics.some((m) => m.personal) && (
          <label className="level-effect">
            <input type="checkbox" checked={bonus} onChange={(e) => setBonus(e.target.checked)} />
            Include my bonuses
          </label>
        )}
        {hull && (
          <select
            className="level-effect"
            aria-label="Ship type"
            value={ship}
            onChange={(e) => setShip(Number(e.target.value))}
          >
            {data.hulls.map((h, i) => (
              <option value={i} key={h.name}>
                {h.name} · Lv. {h.minimum}
              </option>
            ))}
          </select>
        )}
        {!isGovernment && (
          <select
            className="level-price"
            aria-label="Government Building level for build times"
            value={government}
            onChange={(e) => {
              const value = Number(e.target.value);
              setPreview(value === local ? undefined : value);
            }}
          >
            {data.governmentDiscounts.map((reduction, i) => (
              <option key={i} value={i}>
                Government {i ? "Lv. " + i + " · −" + reduction + "%" : "off · Base time"}
                {local === i ? " (here)" : ""}
              </option>
            ))}
          </select>
        )}
        {level > 0 && (
          <button className="level-jump" onClick={jump}>
            Go to my level · {level}
          </button>
        )}
      </div>
      {hull && (!!hull.classes?.length || !!hull.requirements.length) && (
        <p className="level-effect">
          {hull.name} requires {hull.classes?.join(" or ")}
          {hull.classes?.length && hull.requirements.length ? " and " : null}
          <Requirements items={hull.requirements} />.
        </p>
      )}
      {hasEffects && (
        <small className="level-effect level-note">
          {hull
            ? "Green shows the time saved per ship compared with the previous level."
            : "Green numbers show the increase over the previous level."}
        </small>
      )}
      <div
        className="level-frame"
        ref={frame}
        tabIndex={0}
        role="region"
        aria-label={data.name + " levels"}
      >
        <table aria-label={data.name + " upgrades"}>
          <thead>
            <tr>
              <th scope="col">Lv.</th>
              {data.metrics.map((m) => (
                <th className="level-effect" scope="col" key={m.label}>
                  {m.label}
                </th>
              ))}
              {hull && (
                <th className="level-effect" scope="col">
                  Per ship
                </th>
              )}
              {prices.map(([k, Icon, color]) => (
                <th className="level-price single-price" scope="col" key={k} title={k}>
                  <span>
                    <Icon className={color} />
                    <span className="price-label">{k}</span>
                  </span>
                </th>
              ))}
              <th className="level-price grouped-prices" scope="col">
                Upgrade cost
              </th>
              <th className="level-price" scope="col">
                Build time
              </th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map(({ level: n, cost, seconds }) => (
              <tr key={n} aria-current={n === level ? "true" : undefined}>
                <th scope="row">{n}</th>
                {data.metrics.map((metric) => {
                  const v = bonus && metric.personal ? metric.personal : metric.values;
                  const offset = capacity != null && v[level] != null ? capacity - v[level] : 0;
                  const gain = v[n] - v[n - 1];
                  return (
                    <td className="level-effect" key={metric.label}>
                      {metric.percent ? v[n] + "%" : fmt(v[n] + offset)}
                      <small>
                        {gain > 0 ? "+" : ""}
                        {metric.percent ? gain.toFixed(1) + " pp" : fmt(gain)}
                      </small>
                    </td>
                  );
                })}
                {hull && (
                  <td className="level-effect">
                    <ShipTime times={hull.seconds} level={n} />
                  </td>
                )}
                {prices.map(([k]) => (
                  <td className="level-price single-price" key={k}>
                    {cost[k] ? fmt(cost[k]) : "—"}
                  </td>
                ))}
                <td className="level-price grouped-prices">
                  <div>
                    {prices.map(([k, Icon, color]) => (
                      <span key={k}>
                        <Icon className={color} />
                        <span className="sr-only">{k} </span>
                        {cost[k] ? fmt(cost[k]) : "—"}
                      </span>
                    ))}
                  </div>
                </td>
                <BuildTime
                  seconds={seconds}
                  reduction={data.governmentDiscounts[isGovernment ? n - 1 : government] ?? 0}
                />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
