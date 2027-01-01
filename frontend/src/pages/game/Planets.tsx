import { ModelImage } from "@/components/game/ModelImage";
import { FreightPolicy, roles } from "./freight/Policy";
import WikiLink from "@/wiki/WikiLink";
import { planetImage } from "@/lib/planets";
import { buildingArt } from "@/lib/buildingArt";
import { shipArt } from "@/lib/shipArt";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Layers, Tag, ChevronRight, RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { formatNumber as fmt, formatTime } from "@/lib/utils";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { Filters, License, Pager, useSheet, message, ore, type World } from "./empire/shared";
import { Orders, actions, type Command } from "./empire/Orders";

const tabs = ["Overview", "Buildings", "Military", "Production", "Trading"] as const;
const short = ["Titanium", "Silicate", "Isotope"];
type Tab = (typeof tabs)[number];
type Column = [string, string, (p: World) => ReactNode, string?];
function Countdown({ end }: { end: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{formatTime(Math.max(0, Math.ceil((end - now) / 1000)))}</>;
}
function Meter({ value }: { value: number }) {
  return (
    <div className="em-stat">
      {value}%
      <div className="em-meter">
        <i
          style={{
            width: Math.min(value, 100) + "%",
            background: value >= 95 ? "var(--primary)" : undefined,
          }}
        />
      </div>
    </div>
  );
}
export default function Planets() {
  const { user, selectedPlanet, selectPlanet, refreshUser } = useGame();
  const view = useSheet(),
    d = view.data;
  const [params] = useSearchParams();
  const [freight, setFreight] = useState<string[]>();
  const port = freight?.length === 1 ? d?.rows.find((p) => p.id === freight[0]) : undefined;
  const [tab, open] = useState<Tab>(params.get("tab") === "trading" ? "Trading" : "Overview"),
    [selected, pick] = useState<string[]>([]),
    [cmd, review] = useState<Command>();
  const [listing, setListing] = useState(false);
  const sequence = useRef(0);
  const clear = () => {
    sequence.current++;
    pick([]);
  };
  const refresh = () => {
    clear();
    view.reload();
    void refreshUser();
  };
  async function selectAll() {
    const token = ++sequence.current;
    setListing(true);
    try {
      const { data } = await api.get("/empire", { params: { ...view.params, selection: 1 } });
      if (token === sequence.current) pick(data);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setListing(false);
    }
  }
  if (!user || !d)
    return (
      <div className="command">
        {view.error || "Loading empire…"}
        {view.error && (
          <button className="control" onClick={view.reload}>
            Retry
          </button>
        )}
      </div>
    );
  const automation = d.tech.includes("AUTO_BUILD") || d.tech.includes("AUTO_SHIPS");
  const autoFreight = d.tech.includes("AUTO_FREIGHT");
  const ids = new Set(selected),
    all = d.rows.length > 0 && d.rows.every((r) => ids.has(r.id));
  const togglePage = () => {
    for (const r of d.rows)
      if (all) ids.delete(r.id);
      else ids.add(r.id);
    pick([...ids]);
  };
  const goto = (p: World, to: string, text: ReactNode) => (
    <Link onClick={() => selectPlanet(p.id)} to={to}>
      {text}
    </Link>
  );
  const columns: Column[] = [];
  if (tab === "Overview")
    columns.push(
      ["Storage", "storage", (p) => <Meter value={p.storage} />],
      [
        "Housing",
        "housing",
        (p) => (
          <div title={fmt(p.population) + " free of " + fmt(p.populationCapacity)}>
            <Meter value={p.housing} />
          </div>
        ),
      ],
      [
        "Construction",
        "build",
        (p) =>
          goto(
            p,
            "/buildings",
            p.construction.length ? (
              <>
                {d.buildings[p.construction[0].type]} {p.construction[0].level}
                <small>
                  <Countdown end={p.construction[0].finish} />{" "}
                  {p.construction.length > 1 && " · +" + (p.construction.length - 1)}
                </small>
              </>
            ) : p.autoConstruction?.status ? (
              <>
                {p.autoConstruction.next}
                <small className={p.autoConstruction.next ? "text-primary" : ""}>
                  {p.autoConstruction.status}
                </small>
              </>
            ) : (
              <small>Idle</small>
            ),
          ),
      ],
      [
        "Shipyard",
        "yard",
        (p) =>
          goto(
            p,
            "/shipyard",
            p.siege ? (
              "Paused"
            ) : p.yard ? (
              <>
                {d.ships[p.yard]?.name}
                <small>{fmt(p.pending[p.yard])} left</small>
              </>
            ) : (
              <small>Idle</small>
            ),
          ),
      ],
      ["Home", "stationed", (p) => goto(p, "/fleet", fmt(p.stationed))],
      [
        "Template",
        "plan",
        (p) => (
          <button className="em-link" onClick={() => review({ kind: "assign", ids: [p.id] })}>
            {p.plan?.replace(" (Predefined)", "") || "Assign"}
            {(p.autoBuild || p.autoShips) && (
              <small>
                Auto ·{" "}
                {[
                  p.autoBuild &&
                    (p.autoConstruction?.total
                      ? "Build " + p.autoConstruction.done + "/" + p.autoConstruction.total
                      : "Build"),
                  p.autoShips && "Fleet",
                ]
                  .filter(Boolean)
                  .join(" + ")}
              </small>
            )}
          </button>
        ),
      ],
      [
        "Alerts",
        "danger",
        (p) =>
          p.siege ? (
            <Link className="em-alert" to={"/conquest/" + p.id}>
              Under siege
            </Link>
          ) : p.incoming ? (
            <Link className="em-alert" to="/dashboard#defense">
              {p.incoming} inbound
            </Link>
          ) : (
            "—"
          ),
      ],
    );
  if (tab === "Buildings")
    for (const [type, label] of Object.entries(d.buildings))
      columns.push([
        label,
        "b." + type,
        (p) => {
          const n = p.construction.filter((b) => b.type === type).length;
          return (
            <button
              className="em-level"
              aria-label={p.name + " · Upgrade " + label}
              onClick={() => review({ kind: "upgrade", type, ids: [p.id] })}
            >
              {p.buildings[type] || "–"}
              {n > 0 && <sup> +{n}</sup>}
            </button>
          );
        },
        buildingArt(type, 10),
      ]);
  if (tab === "Military") {
    for (const [type, s] of Object.entries(d.ships))
      columns.push([
        s.name,
        "s." + type,
        (p) =>
          goto(
            p,
            "/shipyard",
            <>
              {p.home[type] ? fmt(p.home[type]) : "–"}
              {(p.away[type] || 0) + (p.pending[type] || 0) > 0 && (
                <small>
                  {p.away[type] || 0} / {p.pending[type] || 0}
                </small>
              )}
            </>,
          ),
        shipArt(type),
      ]);
    columns.push(
      ["At home", "available", (p) => p.available + "%"],
      ["Offense", "power", (p) => fmt(p.power)],
    );
  }
  if (tab === "Production") {
    ore.forEach((k, i) =>
      columns.push([
        short[i] + " / h",
        "r." + k,
        (p) => <span className="text-chart-4">+{fmt(p.production[k])}</span>,
      ]),
    );
    columns.push(
      [
        "First full",
        "fill",
        (p) =>
          p.fill === null ? (
            "—"
          ) : p.fill === 0 ? (
            <span className="text-primary">Full</span>
          ) : (
            formatTime(Math.ceil(p.fill))
          ),
      ],
      ["Storage", "storage", (p) => <Meter value={p.storage} />],
    );
  }
  if (tab === "Trading") {
    ore.forEach((k, i) =>
      columns.push([
        short[i],
        k,
        (p) => (
          <span className={p[k] === Math.min(...ore.map((o) => p[o])) ? "text-primary" : ""}>
            {fmt(p[k])}
          </span>
        ),
      ]),
    );
    columns.push(
      [
        "Hub",
        "b.TRADING_HUB",
        (p) => (
          <Link className="em-link" to={"/trading?tab=transport&from=" + p.id}>
            {p.buildings.TRADING_HUB ? "Level " + p.buildings.TRADING_HUB : "Receive"} →
          </Link>
        ),
      ],
      [
        "Auto freight",
        "freightRole",
        (p) => (
          <button
            className="em-link"
            title={p.freightStatus ?? "Configure automatic freight"}
            onClick={() => setFreight([p.id])}
          >
            {roles[p.freightRole]}
            <small>
              {p.freightRole !== "off" &&
                (p.freightGroup
                  ? (user.tags.find((t) => t.id === p.freightGroup)?.name ?? "Missing group")
                  : "Empire pool")}
            </small>
          </button>
        ),
      ],
      ["Flux slots", "capacity", (p) => fmt(p.capacity)],
      ["Flux now", "flux", (p) => goto(p, "/trading", fmt(p.flux) + " →")],
    );
  }
  if (!autoFreight) {
    const index = columns.findIndex(([, key]) => key === "freightRole");
    if (index >= 0) columns.splice(index, 1);
  }
  const pageActions = (
    {
      Overview: ["next", "rebuild", "assign", "automation", "tag", "untag"],
      Buildings: ["next", "fill", "assign", "automation", "tag", "untag"],
      Military: ["rebuild", "assign", "automation", "tag", "untag"],
      Production: ["next", "fill", "tag", "untag"],
      Trading: ["exchange", "tag", "untag"],
    } as const
  )[tab].filter(kind => kind !== "automation" || automation);
  const sortHead = (label: string, key: string, image?: string) => (
    <button onClick={() => view.change(key)} title={label} aria-label={"Sort by " + label}>
      {image ? (
        <span>
          <ModelImage alt="" width="46" src={image} />
          <span className="em-type">{label}</span>
        </span>
      ) : (
        label
      )}
      {view.sort === key && (view.desc ? <ArrowDown /> : <ArrowUp />)}
    </button>
  );
  return (
    <div className="command empire">
      <header className="page-title">
        <h1>
          Empire <WikiLink topic="management" />
        </h1>
        <nav>
          <Link to="/templates">
            <Layers />
            Templates
          </Link>
          <Link to="/tags">
            <Tag />
            Groups
          </Link>
        </nav>
      </header>
      <License capacity={d.licenses} onBuy={view.reload} />
      <div className="em-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              open(t);
              view.resetSort("name");
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <Filters view={view} clear={clear}>
        <select
          aria-label="Status"
          value={view.filter}
          onChange={(e) => {
            view.filterBy(e.target.value);
            clear();
          }}
        >
          <option value="">All statuses</option>
          <option value="idle">Idle construction</option>
          <option value="yard">Idle shipyard</option>
          <option value="full">Storage full</option>
          <option value="danger">Under threat</option>
          <option value="unassigned">No template</option>
          {automation && <option value="auto">Automated</option>}
          <option value="trade">Flux available</option>
        </select>
        <button className="control" disabled={view.busy} aria-label="Refresh" onClick={view.reload}>
          <RefreshCw />
        </button>
      </Filters>
      {view.error && <p role="alert">{view.error}</p>}
      <section className="well em-ledger" data-tab={tab}>
        <div className="em-tools em-totals">
          {selected.length ? (
            <>
              <strong>{fmt(selected.length)} selected</strong>
              {selected.length < d.total && (
                <button disabled={listing || view.busy} onClick={selectAll}>
                  Select all {fmt(d.total)}
                </button>
              )}
              <button onClick={clear}>Clear</button>
              <select
                aria-label="Bulk action"
                value=""
                onChange={(e) =>
                  e.target.value === "freight"
                    ? setFreight(selected)
                    : review({ kind: e.target.value as Command["kind"], ids: selected })
                }
              >
                <option value="" disabled>
                  Manage selected…
                </option>
                {autoFreight && <option value="freight">Automatic freight</option>}
                {pageActions.map((k) => (
                  <option key={k} value={k}>
                    {actions[k]}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <strong>{fmt(d.total)} planets</strong>
              {tab === "Production" ? (
                ore.map((k, i) => (
                  <span key={k}>
                    {short[i]} <b>+{fmt(d.totals[k])}/h</b>
                  </span>
                ))
              ) : tab === "Trading" ? (
                <span>{fmt(d.totals.flux)} Flux available · lowest stock highlighted</span>
              ) : tab === "Military" ? (
                <span>{fmt(d.totals.stationed)} at home · below each count, away / queued</span>
              ) : tab === "Buildings" ? (
                <span>Click a level to upgrade · + queued</span>
              ) : (
                <>
                  <button onClick={() => view.filterBy(view.filter === "idle" ? "" : "idle")}>
                    {d.totals.idle} idle builders
                  </button>
                  <button
                    className={d.totals.danger ? "em-alert" : ""}
                    onClick={() => view.filterBy(view.filter === "danger" ? "" : "danger")}
                  >
                    {d.totals.danger} under threat
                  </button>
                </>
              )}
              <button
                className="em-all"
                disabled={!d.total || view.busy || listing}
                onClick={selectAll}
              >
                Select all
              </button>
            </>
          )}
        </div>
        {tab === "Overview" && (
          <div className="em-sort-phone">
            <label>
              <input
                type="checkbox"
                checked={all}
                aria-label="Select visible planets"
                onChange={togglePage}
              />{" "}
              Page
            </label>
            <select
              aria-label="Sort overview"
              value={view.sort}
              onChange={(e) => view.change(e.target.value)}
            >
              <option value="name">Name</option>
              {columns.map(([label, key]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button aria-label="Reverse order" onClick={() => view.change(view.sort)}>
              {view.desc ? <ArrowDown /> : <ArrowUp />}
            </button>
          </div>
        )}
        <div className="em-scroll" key={tab + d.page}>
          <table className={tab === "Buildings" || tab === "Military" ? "em-matrix" : ""}>
            <thead>
              <tr>
                <th>
                  <div className="em-name">
                    <input
                      type="checkbox"
                      checked={all}
                      aria-label="Select page"
                      onChange={togglePage}
                    />
                    {sortHead("Planet", "name")}
                  </div>
                </th>
                {columns.map(([label, key, , image]) => (
                  <th key={key}>{sortHead(label, key, image)}</th>
                ))}
                {automation && <th aria-label="Manage" />}
              </tr>
            </thead>
            <tbody>
              {d.rows.map((p) => (
                <tr key={p.id} data-picked={ids.has(p.id)}>
                  <td>
                    <div className="em-name">
                      <input
                        type="checkbox"
                        aria-label={"Select " + p.name}
                        checked={ids.has(p.id)}
                        onChange={() => {
                          if (ids.has(p.id)) ids.delete(p.id);
                          else ids.add(p.id);
                          pick([...ids]);
                        }}
                      />
                      <img alt="" src={planetImage(p.planetType)} width="36" />
                      <div>
                        <strong
                          className={
                            p.id === selectedPlanet?.id
                              ? "text-primary"
                              : p.danger
                                ? "em-alert"
                                : ""
                          }
                        >
                          {goto(p, "/dashboard", p.name)}
                        </strong>
                        <small>
                          <Link to={"/map?x=" + p.x + "&y=" + p.y}>
                            [{p.x}, {p.y}]
                          </Link>{" "}
                          {p.tagIds.map((id) => {
                            const t = user.tags.find((t) => t.id === id);
                            return t ? (
                              <span key={id} title={t.name} style={{ color: t.color }}>
                                {" "}
                                ●
                              </span>
                            ) : null;
                          })}
                        </small>
                      </div>
                    </div>
                  </td>
                  {columns.map(([label, key, render]) => (
                    <td key={key} data-label={label}>
                      {render(p)}
                    </td>
                  ))}
                  {automation && <td>
                    <button
                      className="em-level"
                      aria-label={"Automation on " + p.name}
                      onClick={() => review({ kind: "automation", ids: [p.id] })}
                    >
                      <Settings2 />
                    </button>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!d.total && <p className="p-5">No planets match these filters.</p>}
        <footer>
          <span>
            {selected.length ? (
              <button onClick={() => review({ kind: pageActions[0], ids: selected })}>
                {actions[pageActions[0]]} <ChevronRight />
              </button>
            ) : (
              "Select planets to issue orders"
            )}
          </span>
          <Pager view={view} />
        </footer>
      </section>
      {freight && (
        <FreightPolicy
          ids={freight}
          initial={port ? { role: port.freightRole, group: port.freightGroup } : undefined}
          refresh={refresh}
          close={() => setFreight(undefined)}
        />
      )}
      {cmd && <Orders cmd={cmd} data={d} close={() => review(undefined)} refresh={refresh} />}
    </div>
  );
}
