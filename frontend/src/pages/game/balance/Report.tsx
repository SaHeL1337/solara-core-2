import { useState } from "react";
import { Download, TriangleAlert } from "lucide-react";
import {
  type Numbers,
  type Result,
  type Scenario,
  number,
  duration,
  label,
  letter,
  download,
} from "./types";

const metrics: Record<string, string> = {
  hourly: "Total production / h",
  titaniumRate: "Titanium / h",
  silicateRate: "Silicate / h",
  isotopeRate: "Isotope / h",
  levels: "Building levels",
  free: "Free population",
  capacity: "Housing capacity",
  ships: "Ships",
  offense: "Fleet offense",
  defVsFighter: "Defense vs Fighters",
  defVsBattleship: "Defense vs Battleships",
  mined: "Ore mined",
  raided: "Pirate loot returned",
  scans: "Signals decoded",
  earned: "Flux earned",
  spentFlux: "Flux spent",
  flux: "Flux balance",
  wasted: "Overflow",
  idle: "Construction idle (s)",
  points: "Total points",
  buildings: "Building points",
  units: "Unit points",
  research: "Research points",
  titanium: "Titanium stock",
  silicate: "Silicate stock",
  isotope: "Isotope stock",
  storage: "Storage per material",
};
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const sum = (values: Numbers) => Object.values(values).reduce((a, b) => a + b, 0);
const materials = ["titanium", "silicate", "isotope"];
const final = (r: Result) => r.history[r.history.length - 1];
const milestones = [
  "First upgrade",
  "Shipyard",
  "First ship built",
  "First Miner",
  "First mining return",
  "First Fighter",
  "First exchange",
  "First research",
  "First Colony Ship",
  "Colony Ship built",
  "Expansion ready",
  "All mines 10",
  "All mines 20",
  "All mines 40",
  "First overflow",
];
type Props = { data: Result[]; runs: Scenario[]; tab: string; hours: number; seed: number };

function Chart({ data, runs }: Pick<Props, "data" | "runs">) {
  const [metric, setMetric] = useState("hourly");
  const [index, setIndex] = useState<number>();
  const length = final(data[0]).t;
  const ticks = data[0].history;
  const at = index == null ? ticks.length - 1 : Math.min(ticks.length - 1, index);
  const top = Math.max(1, ...data.flatMap((r) => r.history.map((p) => p[metric])));
  const x = (t: number) => (1000 * t) / length,
    y = (v: number) => 200 * (1 - v / top);
  const colors = ["var(--primary)", "var(--chart-4)"];
  return (
    <section className="well lab-chart">
      <div className="lab-row">
        <select
          aria-label="Chart metric"
          value={metric}
          onChange={(e) => setMetric(e.target.value)}
        >
          {Object.entries(metrics).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
          <optgroup label="Building levels">
            {Object.keys(data[0].table.buildings).map((k) => (
              <option value={k} key={k}>
                {label(k)}
              </option>
            ))}
          </optgroup>
        </select>
        <small>
          {index == null ? "End of run" : ticks[at].t ? "After " + duration(ticks[at].t) : "Start"}
        </small>
      </div>
      <div className="lab-pair">
        {data.map((r, i) => (
          <div key={i}>
            <strong className={"mark" + i}>
              {letter(i)} · {number(r.history[at][metric])}
            </strong>
            <small>
              {runs[i].preset.name} · {runs[i].strategy} · {runs[i].activity}
            </small>
          </div>
        ))}
      </div>
      <div className="lab-plot">
        {[0, 1, 2, 3, 4].map((n) => (
          <small key={n} style={{ top: n * 25 + "%" }}>
            {compact.format(top * (1 - n / 4))}
          </small>
        ))}
        <svg
          viewBox="0 -5 1000 210"
          preserveAspectRatio="none"
          aria-label="Comparison over time"
          role="img"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect(),
              t = ((e.clientX - box.left) * length) / box.width;
            setIndex(
              ticks.reduce(
                (best, p, i) => (Math.abs(p.t - t) < Math.abs(ticks[best].t - t) ? i : best),
                0,
              ),
            );
          }}
          onPointerLeave={() => setIndex(undefined)}
        >
          {[0, 50, 100, 150, 200].map((n) => (
            <path
              key={n}
              d={"M0 " + n + "h1000"}
              stroke="var(--border)"
              strokeDasharray={n === 200 ? "" : "3 5"}
            />
          ))}
          {data.map((r, i) => (
            <polyline
              key={i}
              points={r.history.map((p) => x(p.t) + "," + y(p[metric])).join(" ")}
              stroke={colors[i]}
              fill="none"
              strokeWidth="2.5"
              strokeDasharray={i ? "7 4" : ""}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
            />
          ))}
          <path d={"M" + x(ticks[at].t) + " 0v200"} stroke="var(--muted-foreground)" />
        </svg>
        <div>
          {[0, 1, 2, 3, 4].map((n) => (
            <small key={n}>{n ? duration((length * n) / 4) : "Start"}</small>
          ))}
        </div>
      </div>
    </section>
  );
}

type Line = [string, (r: Result) => number, ("time" | "percent" | "milestone")?];
function Stats({ title, rows, data }: { title: string; rows: Line[]; data: Result[] }) {
  return (
    <section className="well lab-stats">
      <div>
        <h2>{title}</h2>
        <b className="mark0">A</b>
        <b className="mark1">B</b>
      </div>
      {rows.map(([name, get, format]) => (
        <div key={name}>
          <span>{name}</span>
          {data.map((r, i) => {
            const n = get(r);
            return (
              <span key={i}>
                {n == null
                  ? "—"
                  : format === "milestone" && !n
                    ? "At start"
                    : format === "time" || format === "milestone"
                      ? duration(n)
                      : format === "percent"
                        ? (n * 100).toFixed(1) + "%"
                        : number(n)}
              </span>
            );
          })}
        </div>
      ))}
    </section>
  );
}
function Curves({ data }: Pick<Props, "data">) {
  const [type, setType] = useState("TITANIUM_MINE");
  const table = data[0].table;
  const building = table.buildings[type];
  const ship = table.ships[type];
  const mine = ["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"].includes(type);
  const tech = type === "research";
  const output =
    type === "STORAGE"
      ? "Capacity"
      : type === "HOUSING_BLOCK"
        ? "Housing"
        : type === "PLANETARY_DEFENSE"
          ? "Siege damage"
          : type === "SHIELD_GENERATOR"
            ? "Stock protected (%)"
            : "Base / h";
  const rows = tech
    ? Object.keys(table.research)
    : Array.from({ length: (building || ship).length - 1 }, (_, i) => i + 1);
  const compare = (values: number[], fmt = number) => {
    const [a, b] = values;
    return a === b ? (
      fmt(a)
    ) : (
      <>
        <span className="mark0">{fmt(a)}</span> <span className="mark1">{fmt(b)}</span>
      </>
    );
  };
  return (
    <section className="well lab-curves">
      <div className="lab-row">
        <select
          aria-label="Progression table"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <optgroup label="Buildings">
            {Object.keys(table.buildings).map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Shipyard times">
            {Object.keys(table.ships).map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </optgroup>
          <option value="research">Research</option>
        </select>
        <small>
          Differences show <b className="mark0">A</b> then <b className="mark1">B</b>. Matching
          values appear once.
        </small>
      </div>
      <div className="lab-scroll">
        <table>
          <thead>
            <tr>
              {(tech
                ? ["Research", "Flux", "Time"]
                : ship
                  ? ["Yard level", "Time per ship"]
                  : [
                      "Level",
                      "Titanium",
                      "Silicate",
                      "Isotope",
                      "Crew",
                      "Base time",
                      output,
                      ...(mine ? ["Time to fund"] : []),
                      "Total cost",
                      "Total base time",
                    ]
              ).map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((key) => {
              if (typeof key === "string") {
                const values = data.map((r) => r.table.research[key]);
                return (
                  <tr key={key}>
                    <td>{values[0].name}</td>
                    <td>{compare(values.map((x) => x.flux))}</td>
                    <td>
                      {compare(
                        values.map((x) => x.seconds),
                        duration,
                      )}
                    </td>
                  </tr>
                );
              }
              if (ship)
                return (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>
                      {compare(
                        data.map((r) => r.table.ships[type][key]),
                        duration,
                      )}
                    </td>
                  </tr>
                );
              const values = data.map((r) => r.table.buildings[type][key]);
              return (
                <tr key={key}>
                  <td>
                    {key}
                    {values.map(
                      (v, i) =>
                        v.issue && (
                          <small className="warn" key={i}>
                            {letter(i)} · {v.issue}
                          </small>
                        ),
                    )}
                  </td>
                  {[...materials, "population"].map((k) => (
                    <td key={k}>{compare(values.map((v) => v.cost[k]))}</td>
                  ))}
                  <td>
                    {compare(
                      values.map((v) => v.seconds),
                      duration,
                    )}
                  </td>
                  <td>{compare(values.map((v) => v.output))}</td>
                  {mine && (
                    <td>
                      {key === 1
                        ? "—"
                        : compare(
                            data.map(({ table }, i) =>
                              Math.ceil(
                                Math.max(
                                  ...["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR"].map(
                                    (k, j) =>
                                      (3600 * values[i].cost[materials[j]]) /
                                      table.buildings[k][key - 1].output,
                                  ),
                                ),
                              ),
                            ),
                            duration,
                          )}
                    </td>
                  )}
                  <td>{compare(values.map((v) => v.cumulative))}</td>
                  <td>
                    {compare(
                      values.map((v) => v.secondsTotal),
                      duration,
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small>
        {ship
          ? "Times are shown for every yard level, including locked levels."
          : tech
            ? "All classes and prerequisite branches are shown."
            : "Total cost adds all materials through that level. Production excludes research and class bonuses."}
        {mine &&
          " Time to fund starts with empty stores and all three mines one level below the target."}
      </small>
    </section>
  );
}

export default function Report({ data, runs, tab, hours, seed }: Props) {
  const warnings = data.flatMap((r, i) => r.table.warnings.map((x) => letter(i) + " · " + x));
  return (
    <>
      {!!warnings.length && (
        <div className="well lab-warnings">
          <h2>
            <TriangleAlert />
            Balance checks
          </h2>
          {warnings.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </div>
      )}
      {tab === "Overview" && (
        <>
          <Chart data={data} runs={runs} />
          <div className="lab-pair">
            <Stats
              title="Milestones"
              rows={milestones.map((k) => [k, (r) => r.milestones[k], "milestone"])}
              data={data}
            />
            <div className="lab-stack">
              <Stats
                title="Planet"
                data={data}
                rows={[
                  ["Production / h", (r) => final(r).hourly],
                  ["Building levels", (r) => final(r).levels],
                  ["Ships", (r) => final(r).ships],
                  ["Fleet offense", (r) => final(r).offense],
                  ["Defense vs Fighters", (r) => final(r).defVsFighter],
                  ["Defense vs Battleships", (r) => final(r).defVsBattleship],
                  ["Research complete", (r) => r.done.length],
                  ["Free population", (r) => final(r).free],
                  ["Housing capacity", (r) => final(r).capacity],
                  ["Construction idle", (r) => final(r).idle / final(r).t, "percent"],
                  ["Overflow", (r) => final(r).wasted],
                ]}
              />
              <Stats
                title="Highscore"
                rows={[
                  ["Buildings", (r) => final(r).buildings],
                  ["Units", (r) => final(r).units],
                  ["Research", (r) => final(r).research],
                  ["Total points", (r) => final(r).points],
                ]}
                data={data}
              />
            </div>
          </div>
          <small>
            — means the milestone was never reached. A seeded ship counts as available at the start.
          </small>
        </>
      )}
      {tab === "Economy" && (
        <div className="lab-pair">
          <div className="lab-stack">
            <Stats
              title="Materials"
              data={data}
              rows={materials.flatMap<Line>((k) => [
                [label(k) + " produced", (r) => r.produced[k]],
                ["Mined " + k, (r) => r.mined[k]],
                ["Raided " + k, (r) => r.raided[k]],
                ["Spent " + k, (r) => r.spent[k]],
                ["Lost " + k, (r) => r.wasted[k]],
                ["Final " + k, (r) => final(r)[k]],
              ])}
            />
            <Stats
              title="Expeditions"
              data={data}
              rows={[
                ["Pirate raids launched", (r) => r.encounters.raids],
                ["Victories", (r) => r.encounters.wins],
                ["Fighters lost", (r) => r.encounters.losses],
                ["Raid cargo", (r) => sum(r.raided)],
                ["Leads found", (r) => r.encounters.leads],
                ["Surveys launched", (r) => r.encounters.scans],
                ["Signals decoded", (r) => r.encounters.decoded],
                ["Survey and raid Flux", (r) => r.encounters.flux],
                ["Lost races", (r) => r.encounters.misses],
                ["Contested mining trips", (r) => r.encounters.contested],
                [
                  "Active income share",
                  (r) =>
                    (sum(r.raided) + sum(r.mined)) /
                    Math.max(1, sum(r.produced) + sum(r.mined) + sum(r.raided)),
                  "percent",
                ],
              ]}
            />
            <Stats
              title="Flux"
              data={data}
              rows={[
                ["Exchange", (r) => r.traded],
                ["Discoveries", (r) => r.foundFlux],
                ["Research spent", (r) => final(r).spentFlux],
                ["Balance", (r) => final(r).flux],
              ]}
            />
            <Stats
              title="Buildings"
              data={data}
              rows={Object.keys(data[0].table.buildings).map((k) => [label(k), (r) => final(r)[k]])}
            />
          </div>
          <div className="lab-stack">
            <Stats
              title="Idle time"
              data={data}
              rows={[
                ["Construction", (r) => final(r).idle, "time"],
                ["Offline", (r) => r.idle.offline, "time"],
                ["Waiting for titanium", (r) => r.idle.titanium, "time"],
                ["Waiting for silicate", (r) => r.idle.silicate, "time"],
                ["Waiting for isotope", (r) => r.idle.isotope, "time"],
                ["Housing blocked", (r) => r.idle.housing, "time"],
                ["Storage blocked", (r) => r.idle.storage, "time"],
                ["No next target", (r) => r.idle.complete, "time"],
                ["Shipyard", (r) => r.yardIdle, "time"],
                ["Research", (r) => r.labIdle, "time"],
              ]}
            />
            <Stats
              title="Fleet"
              data={data}
              rows={Object.keys(data[0].fleet).map((k) => [label(k), (r) => r.fleet[k]])}
            />
            <Stats
              title="Activity"
              data={data}
              rows={[
                ["Visits", (r) => r.visitsMade],
                ["Mining returns", (r) => r.returns],
                ["Ore hauled", (r) => sum(r.mined)],
                [
                  "Overflow share",
                  (r) =>
                    sum(r.wasted) / Math.max(1, sum(r.produced) + sum(r.mined) + sum(r.raided)),
                  "percent",
                ],
              ]}
            />
            <small>
              Offline and waiting times break down construction idle time. Shipyard and research
              idle time include the period before unlock.
            </small>
          </div>
        </div>
      )}
      {tab === "Curves" && <Curves data={data} />}
      {tab === "Timeline" && (
        <div className="lab-pair">
          {data.map((r, i) => (
            <section className="well lab-timeline" key={i}>
              <h2 className={"mark" + i}>
                {letter(i)} · {runs[i].strategy}
              </h2>
              <small>{number(r.events)} simulation steps · Up to 100 completion events</small>
              {!r.log.length && <p>No completions</p>}
              {r.log.map(({ at, message }, j) => (
                <div key={j}>
                  {j === 60 && r.log.length === 100 && <small>Latest 40 events</small>}
                  <span>{duration(at)}</span>
                  {message}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <div className="lab-row lab-footer">
        <small>
          One planet · {duration(hours * 3600)} · Seed {seed}
        </small>
        <button
          className="control"
          onClick={() => download({ runs, hours, seed, results: data }, "solara-comparison")}
        >
          <Download />
          Download report
        </button>
      </div>
    </>
  );
}

type StyleRow = { strategy: string; activity: string; milestones: Numbers; last: Numbers };
export function Styles({ rows }: { rows: StyleRow[] }) {
  const columns: [string, (r: StyleRow) => number, boolean?][] = [
    ["First Fighter", (r) => r.milestones["First Fighter"], true],
    ["First research", (r) => r.milestones["First research"], true],
    ["Expansion ready", (r) => r.milestones["Expansion ready"], true],
    ["All mines 20", (r) => r.milestones["All mines 20"], true],
    ["Production / h", (r) => r.last.hourly],
    ["Fleet offense", (r) => r.last.offense],
    ["Ore mined", (r) => r.last.mined],
    ["Flux earned", (r) => r.last.earned],
    ["Overflow", (r) => r.last.wasted],
    ["Points", (r) => r.last.points],
  ];
  const [sort, setSort] = useState(-1),
    [desc, setDesc] = useState(false);
  const sorted =
    sort < 0
      ? rows
      : [...rows].sort((a, b) => {
          const av = columns[sort][1](a),
            bv = columns[sort][1](b);
          if (av == null || bv == null) return Number(av == null) - Number(bv == null);
          return desc ? bv - av : av - bv;
        });
  return (
    <>
      <div className="lab-scroll">
        <table>
          <thead>
            <tr>
              <th>
                <button onClick={() => setSort(-1)}>Play style</button>
              </th>
              {columns.map(([key, , time], i) => (
                <th key={key}>
                  <button
                    onClick={() => {
                      setSort(i);
                      setDesc(i === sort ? !desc : !time);
                    }}
                  >
                    {key}
                    {sort === i ? (desc ? " ↓" : " ↑") : " ↕"}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.strategy + r.activity}>
                <td>
                  {r.strategy}
                  <small>{r.activity}</small>
                </td>
                {columns.map(([key, get, time]) => {
                  const value = get(r);
                  return (
                    <td key={key}>
                      {value == null
                        ? "—"
                        : time
                          ? value
                            ? duration(value)
                            : "At start"
                          : number(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-row">
        <small>
          Sort by a column or select Play style to restore the groups. — means unreached.
        </small>
        <button className="control" onClick={() => download(rows, "solara-play-styles")}>
          <Download />
          Download table
        </button>
      </div>
    </>
  );
}
