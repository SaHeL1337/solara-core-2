import {Commander} from "./Commander";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Equal,
  Medal,
  Search,
  Trophy,
  X,
} from "lucide-react";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { formatNumber as fmt } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import "./highscores.css";

const empire = ["planets", "buildings", "units", "research", "all"] as const;
const today = ["mining", "raids", "launches", "flux"] as const;
export const titles = {
  all: "All points",
  buildings: "Buildings",
  units: "Units",
  research: "Research",
  planets: "Planets",
  mining: "Mining",
  raids: "Raid loot",
  launches: "Launches",
  flux: "Flux earned",
};
export type Category = keyof typeof titles;
type Row = Record<Category, number> & {
  rank: number | null;
  previousRank: number | null;
  key: string;
  name: string;
  mine: boolean;
  npc?: boolean;
  gap: number | null;
};
type Board = {
  hasPrevious: boolean;
  category: Category;
  updatedAt: string | null;
  refreshMs: number;
  me: Row | null;
  page: number;
  pageSize: number;
  total: number;
  matches: number;
  rows: Row[];
};

export function Movement({ row }: { row: Pick<Row,"rank"|"previousRank"> }) {
  const { rank, previousRank } = row;
  if (!rank || !previousRank)
    return (
      <span className="hs-move" title="No comparable rank" aria-label="No comparable rank">
        —
      </span>
    );
  const change = previousRank - rank;
  const title =
    (change === 0 ? "Unchanged" : (change > 0 ? "Up " : "Down ") + fmt(Math.abs(change))) +
    " · Yesterday #" +
    fmt(previousRank);
  const Icon = change > 0 ? ArrowUp : change < 0 ? ArrowDown : Equal;
  return (
    <span
      title={title}
      aria-label={title}
      className={"hs-move " + (change > 0 ? "up" : change < 0 ? "down" : "")}
    >
      <Icon size={16} aria-hidden />
      {change !== 0 && fmt(Math.abs(change))}
    </span>
  );
}

function Summary({ board }: { board: Board }) {
  const { me, category, total } = board;
  const unit =
    category === "mining"
      ? "ore"
      : category === "raids"
        ? "loot"
        : category === "flux"
          ? "Flux"
          : category === "launches"
            ? "launches"
            : category === "planets"
              ? "planets"
              : "points";
  if (!me) return <div className="hs-summary">Your place will appear after the next update.</div>;
  return (
    <section className="hs-summary" aria-label="Your standing">
      <div>
        <span>
          Your rank <Movement row={me} />
        </span>
        <strong>
          {me.rank ? "#" + fmt(me.rank) : "—"} <small>of {fmt(total)}</small>
        </strong>
      </div>
      <div>
        <span>
          {titles[category]}
          {(category === "buildings" || category === "units" || category === "research") && " · points"}
        </span>
        <strong>{fmt(me[category])}</strong>
      </div>
      <p>
        {!me.rank ? (
          "No score yet"
        ) : me.rank === 1 ? (
          <>
            <Trophy size={17} /> First place
          </>
        ) : (
          <>
            <b>{fmt(me.gap ?? 0)}</b> {unit} to move up
          </>
        )}
      </p>
    </section>
  );
}

export default function Highscores() {
  const { user } = useGame();
  const population = user?.population;
  const [params, setParams] = useSearchParams();
  const raw = params.get("category") ?? "all";
  const category: Category = Object.hasOwn(titles, raw) ? (raw as Category) : "all";
  const isDaily = today.some((key) => key === category);
  const columns: readonly Category[] = isDaily ? today : empire;
  const [search, setSearch] = useState(params.get("q")??"");
  const [query, setQuery] = useState(params.get("q")??"");
  const [page, setPage] = useState<number | "me">(1);
  const [reload, setReload] = useState(0);
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const mine = useRef<HTMLTableRowElement>(null);
  const jump = useRef(false);
  const panel = useRef<HTMLElement>(null);

  function choose(key: Category) {
    setPage(1);
    setParams(key === "all" ? {} : { category: key });
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    let active = false;
    async function load() {
      clearTimeout(timer);
      if (document.hidden || active) return;
      active = true;
      let delay = 30_000;
      try {
        const {
          data: { data },
        } = await api.get<{ data: Board }>("/statistics/highscores", {
          params: { category, page, q: query },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setBoard(data);
        setError(false);
        // Refresh shortly after the next worker bucket, even across UTC midnight.
        if (data.updatedAt) {
          const bucket = Math.floor(Date.parse(data.updatedAt) / data.refreshMs);
          delay = Math.min(
            data.refreshMs,
            Math.max(30000, (bucket + 1) * data.refreshMs + 18000 - Date.now()),
          );
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        active = false;
        if (!controller.signal.aborted) {
          setBusy(false);
          timer = window.setTimeout(load, delay);
        }
      }
    }
    setBusy(true);
    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [category, query, page, reload]);

  useEffect(() => {
    if (!jump.current || busy || !mine.current) return;
    mine.current.scrollIntoView({ block: "center" });
    mine.current.focus({ preventScroll: true });
    jump.current = false;
  }, [board, busy]);

  const result = board?.category === category ? board : undefined;
  const pages = result ? Math.max(1, Math.ceil(result.matches / result.pageSize)) : 1;
  const updated = result?.updatedAt ? new Date(result.updatedAt) : null;
  const stale = updated && Date.now() - updated.getTime() > 2 * (result?.refreshMs ?? 300000);
  return (
    <div className="highscores">
      <header>
        <h1>
          Highscores <WikiLink topic="statistics" section="highscores" />
        </h1>
        <span className={stale ? "hs-late" : ""}>
          Scores {updated && "updated " + updated.toISOString().slice(11, 16) + " UTC · "}every 5 min
        </span>
      </header>
      {result?.updatedAt && <Summary board={result} />}
      {population && (
        <dl className="hs-population" aria-label="Commander activity">
          <div>
            <dt>Commanders</dt>
            <dd>{fmt(population.registered)}</dd>
          </div>
          <div>
            <dt>Online</dt>
            <dd className="online-count">{fmt(population.online)}</dd>
          </div>
          <div>
            <dt>Active today</dt>
            <dd>{fmt(population.today)}</dd>
          </div>
          <div>
            <dt>Record online</dt>
            <dd>{fmt(population.peak)}</dd>
          </div>
        </dl>
      )}
      <section className="hs-panel" ref={panel} aria-label="Commander rankings" aria-busy={busy}>
        <div className="hs-toolbar">
          <div className="hs-modes" role="group" aria-label="Ranking type">
            <button aria-pressed={!isDaily} onClick={() => choose("all")}>
              Empire
            </button>
            <button aria-pressed={isDaily} onClick={() => choose("mining")}>
              Today
            </button>
          </div>
          <label className="hs-choose">
            <select
              aria-label="Rank by"
              value={category}
              onChange={(e) => choose(e.target.value as Category)}
            >
              {columns.map((k) => (
                <option key={k} value={k}>
                  {titles[k]}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
          <div className="hs-search">
            <Search size={17} />
            <input
              value={search}
              maxLength={80}
              aria-label="Find commander"
              placeholder="Find commander"
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            {search && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button
            className="hs-find"
            onClick={() => {
              setSearch("");
              setQuery("");
              setPage("me");
              jump.current = true;
              setReload((n) => n + 1);
            }}
            disabled={!result?.me}
          >
            <Crosshair size={16} /> Find me
          </button>
        </div>
        {error && (
          <div className="hs-note" role="alert">
            Couldn’t update standings. <button onClick={() => setReload((n) => n + 1)}>Retry</button>
          </div>
        )}
        {!error && !result && (
          <div className="hs-note" role="status">
            Loading standings…
          </div>
        )}
        {result && !updated && <div className="hs-note">The first standings are being calculated.</div>}
        {result && updated && (
          <>
            {!result.hasPrevious && (
              <div className="hs-first">Rank changes will appear after 00:00 UTC.</div>
            )}
            <table className="hs-table">
              <caption className="sr-only">
                Ranked by {titles[category]}. Change since yesterday.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col" title="Change since yesterday">
                    Change
                  </th>
                  <th scope="col">Commander</th>
                  {columns.map((k) => (
                    <th
                      key={k}
                      scope="col"
                      className={category === k ? "chosen" : "other"}
                      aria-sort={category === k ? "descending" : undefined}
                    >
                      <button onClick={() => choose(k)} aria-label={"Rank by " + titles[k]}>
                        {titles[k]}
                        {category === k && <ChevronDown size={15} />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr
                    key={row.key}
                    className={row.mine ? "me" : ""}
                    ref={row.mine ? mine : undefined}
                    tabIndex={row.mine ? -1 : undefined}
                  >
                    <td>
                      <span className="hs-position" data-rank={row.rank}>
                        {row.rank && row.rank <= 3 && <Medal size={17} />}
                        {row.rank ? fmt(row.rank) : "—"}
                      </span>
                    </td>
                    <td>
                      <Movement row={row} />
                    </td>
                    <th scope="row">
                      <Commander profile={row}/>
                      {row.mine && <span className="sr-only"> (your ranking)</span>}
                    </th>
                    {columns.map((k) => (
                      <td key={k} className={category === k ? "chosen" : "other"}>
                        {fmt(row[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!result.rows.length && <div className="hs-note">No matching commanders.</div>}
            <footer>
              <span>Change since yesterday · {isDaily ? "Resets 00:00 UTC" : "Ties share a rank"}</span>
              {pages > 1 && (
                <div>
                  <button
                    disabled={busy || result.page <= 1}
                    aria-label="Previous page"
                    onClick={() => {
                      setPage(result.page - 1);
                      panel.current?.scrollIntoView();
                    }}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  {result.page} / {pages}
                  <button
                    disabled={busy || result.page >= pages}
                    aria-label="Next page"
                    onClick={() => {
                      setPage(result.page + 1);
                      panel.current?.scrollIntoView();
                    }}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              )}
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
