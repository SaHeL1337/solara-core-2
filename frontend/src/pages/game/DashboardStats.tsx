import WikiLink from "@/wiki/WikiLink";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import {
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  Pickaxe,
  Swords,
  Rocket,
  Trophy,
  Flame,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { FluxIcon, TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import api from "@/lib/api";
import { formatNumber as fmt } from "@/lib/utils";

type Cargo = {
  total: number;
  trips: number;
  largest: number;
  titanium: number;
  silicate: number;
  isotope: number;
};
type Day = {
  date: string;
  mining: Cargo & { rare: number; capacity: number; loaded: number; discoveries: number };
  raids: Cargo;
  launches: { total: number; missions: Record<string, number> };
  flux: {
    frontier: number;
    mining: number;
    rifts: number;
    total: number;
    exchanges: number;
    largest: number;
  };
};
type Report = { days: Day[]; serverTime: string; resetAt: string };
const metrics = {
  mining: {
    name: "Mining",
    Icon: Pickaxe,
    color: "var(--chart-2)",
    link: "/map",
    action: "Find asteroids",
  },
  raids: { name: "Raid loot", Icon: Swords, color: "#ff987d", link: "/map", action: "View map" },
  launches: {
    name: "Fleet launches",
    Icon: Rocket,
    color: "var(--chart-4)",
    link: "/fleet",
    action: "Send fleet",
  },
  flux: {
    name: "Flux earned",
    Icon: FluxIcon,
    color: "var(--chart-5)",
    link: "/trading",
    action: "Exchange resources",
  },
};
type Metric = keyof typeof metrics;
const keys = Object.keys(metrics) as Metric[];
const dateLabel = (date: string) =>
  new Date(date + "T00:00:00Z").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const tone = (key: Metric) => ({ "--stat": metrics[key].color }) as CSSProperties;
const height = (value: number, peak: number) =>
  value ? Math.max(4, (value / peak) * 100) + "%" : "2px";

export function DashboardStats() {
  const [report, setReport] = useState<Report>();
  const [failed, setFailed] = useState(false);
  const [metric, setMetric] = useState<Metric>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let timer: number;
    const controller = new AbortController();
    async function load() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      let delay = 60000;
      try {
        const { data } = await api.get<{ data: Report }>("/statistics/daily", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setReport(data.data);
        setFailed(false);
        delay = Math.max(
          1000,
          Math.min(delay, Date.parse(data.data.resetAt) - Date.parse(data.data.serverTime) + 200),
        );
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(load, delay);
      }
    }
    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", load);
    };
  }, [retry]);

  return (
    <section className="module empire-stats">
      <h2>
        Statistics <WikiLink topic="statistics" label="Statistics" /> <span>Resets 00:00 UTC</span>
      </h2>
      {failed ? (
        <button className="stats-retry" onClick={() => setRetry((r) => r + 1)}>
          Stats unavailable · Retry
        </button>
      ) : (
        !report && <p>Loading statistics…</p>
      )}
      {report &&
        keys.map((key) => {
          const { name, Icon } = metrics[key];
          const totals = report.days.map((d) => d[key].total);
          const today = totals.at(-1)!;
          const yesterday = totals.at(-2)!;
          const best = Math.max(...totals.slice(0, -1));
          const week = totals.slice(-7);
          const peak = Math.max(1, ...week);
          return (
            <button
              className="stat-row"
              key={key}
              style={tone(key)}
              onClick={() => setMetric(key)}
              aria-haspopup="dialog"
            >
              <Icon aria-hidden />
              <span className="stat-label">
                {name}
                {best > 0 && today > best && (
                  <small>
                    <Trophy size={14} aria-hidden />
                    <span className="sr-only">30-day </span>Best
                  </small>
                )}
              </span>
              <span className="stat-spark" aria-hidden="true">
                {week.map((v, i) => (
                  <i key={i} style={{ height: height(v, peak) }} />
                ))}
              </span>
              <strong>{fmt(today)}</strong>
              <span className="sr-only">Yesterday {fmt(yesterday)}. View daily report</span>
              <ChevronRight />
            </button>
          );
        })}
      <Link to="/highscores" className="stat-highscores">
        <Trophy size={16} /> Highscores <ArrowRight size={16} />
      </Link>
      {metric && report && (
        <ReportDialog days={report.days} metric={metric} close={() => setMetric(undefined)} />
      )}
    </section>
  );
}

function ReportDialog({ days, metric, close }: { days: Day[]; metric: Metric; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [period, setPeriod] = useState(7);
  const [date, setDate] = useState<string>();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const { name, Icon, link, action } = metrics[metric];
  const range = days.slice(-period);
  const values = range.map((d) => d[metric].total);
  const peak = Math.max(...values);
  const total = values.reduce((a, b) => a + b, 0);
  const picked = range.findIndex((day) => day.date === date);
  const index = picked < 0 ? period - 1 : picked;
  const selected = range[index];
  const current = days.at(-1)![metric].total;
  const yesterday = days.at(-2)![metric].total;
  const best = Math.max(...days.slice(0, -1).map((d) => d[metric].total));
  let streak = 0;
  for (let i = days.length - 1; i >= 0 && days[i][metric].total > 0; i--) streak++;
  const target = current <= yesterday ? yesterday : best;
  const goal =
    best === 0
      ? current
        ? "First active day in 30 days"
        : {
            mining: "Bring home your first mining haul",
            raids: "Bring home loot from a raid",
            launches: "Send a fleet on a mission",
            flux: "Exchange resources or close a rift",
          }[metric]
      : current > best
        ? "New 30-day best"
        : fmt(target - current + 1) +
          " more to beat " +
          (target === yesterday ? "yesterday" : "your 30-day best");
  return (
    <dialog
      ref={ref}
      className="daily-report"
      aria-label={name + " statistics"}
      style={tone(metric)}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <article>
        <header>
          <Icon />
          <h3>{name}</h3>
          {streak > 1 && (
            <span className="stat-streak">
              <Flame />
              {streak}
              {streak === 30 ? "+" : ""}-day streak
            </span>
          )}
          <button aria-label="Close statistics" onClick={close}>
            <X />
          </button>
        </header>
        <div className="stat-score">
          <div>
            <small>Today</small>
            <strong>{fmt(current)}</strong>
          </div>
          <div>
            <small>Yesterday</small>
            <strong>{fmt(yesterday)}</strong>
          </div>
          <div>
            <small>30-day best</small>
            <strong>{fmt(Math.max(current, best))}</strong>
          </div>
        </div>
        <div className="stat-goal">
          <Trophy />
          {goal}
        </div>
        <div className="stat-period">
          <div>
            <strong>{fmt(total)} total</strong>
            <small>{fmt(Math.round((total / period) * 10) / 10)} per day</small>
          </div>
          <div role="group" aria-label="Chart period">
            {[7, 30].map((n) => (
              <button
                key={n}
                aria-pressed={period === n}
                onClick={() => {
                  setPeriod(n);
                  setDate(undefined);
                }}
              >
                {n} days
              </button>
            ))}
          </div>
        </div>
        <div className="stat-chart" aria-label="Daily totals">
          {range.map((day, i) => (
            <button
              key={day.date}
              aria-label={dateLabel(day.date) + ", " + fmt(values[i])}
              title={dateLabel(day.date) + " · " + fmt(values[i])}
              aria-pressed={index === i}
              onClick={() => setDate(day.date)}
            >
              <i style={{ height: height(values[i], peak) }} />
            </button>
          ))}
        </div>
        <div className="stat-axis">
          <span>{dateLabel(range[0].date)}</span>
          <span>{dateLabel(range[Math.floor(period / 2)].date)}</span>
          <span>Today</span>
        </div>
        <div className="stat-day">
          <button
            aria-label="Previous day"
            disabled={!index}
            onClick={() => setDate(range[index - 1].date)}
          >
            <ChevronLeft />
          </button>
          <strong aria-live="polite">
            {index === period - 1 ? "Today" : dateLabel(selected.date)} · {fmt(values[index])}
          </strong>
          <button
            aria-label="Next day"
            disabled={index === period - 1}
            onClick={() => setDate(range[index + 1].date)}
          >
            <ChevronRight />
          </button>
        </div>
        <Breakdown day={selected} metric={metric} />
        <footer>
          <Link to={"/highscores?category=" + metric}>
            <Trophy size={16} /> Today's rankings
          </Link>
          <Link to={link}>
            {action}
            <ArrowRight />
          </Link>
        </footer>
      </article>
    </dialog>
  );
}

function Breakdown({ day, metric }: { day: Day; metric: Metric }) {
  if (metric === "launches")
    return (
      <div className="stat-detail">
        {Object.entries(day.launches.missions)
          .sort((a, b) => b[1] - a[1])
          .map(([mission, count]) => (
            <div key={mission}>
              <span className="capitalize">{mission.toLowerCase()}</span>
              <strong>{fmt(count)}</strong>
            </div>
          ))}
        <small>
          {day.launches.total ? "Counted when fleets depart." : "No fleets launched on this day."}
        </small>
      </div>
    );
  if (metric === "flux")
    return (
      <div className="stat-detail">
        <div>
          Planet exchanges<strong>{fmt(day.flux.exchanges)}</strong>
        </div>
        <div>
          Largest exchange<strong>{fmt(day.flux.largest)} Flux</strong>
        </div>
        <div>
          Wormhole rewards<strong>{fmt(day.flux.rifts ?? 0)} Flux</strong>
        </div>
        <div>
          Mineral discoveries<strong>{fmt(day.flux.mining ?? 0)} Flux</strong>
        </div>
        <div>
          Mine finds, surveys and pirates<strong>{fmt(day.flux.frontier ?? 0)} Flux</strong>
        </div>
        <small>Before spending.</small>
      </div>
    );
  const cargo = day[metric];
  return (
    <div className="stat-detail">
      <div>
        <span>
          <TitaniumIcon className="text-chart-2" />
          Titanium
        </span>
        <strong>{fmt(cargo.titanium)}</strong>
      </div>
      <div>
        <span>
          <SilicateIcon className="text-chart-3" />
          Silicate
        </span>
        <strong>{fmt(cargo.silicate)}</strong>
      </div>
      <div>
        <span>
          <IsotopeIcon className="text-chart-4" />
          Isotope
        </span>
        <strong>{fmt(cargo.isotope)}</strong>
      </div>
      <div>
        {metric === "mining" ? "Mining hauls" : "Raids with loot"}
        <strong>{fmt(cargo.trips)}</strong>
      </div>
      <div>
        Largest haul<strong>{fmt(cargo.largest)}</strong>
      </div>
      {metric === "mining" && (
        <>
          <div>
            Hold utilization
            <strong>
              {day.mining.capacity
                ? Math.round((day.mining.loaded * 100) / day.mining.capacity) + "%"
                : "—"}
            </strong>
          </div>
          <div>
            Rare or better<strong>{day.mining.rare ?? 0} trips</strong>
          </div>
          <div>
            Discoveries<strong>{day.mining.discoveries ?? 0} Flux</strong>
          </div>
          <MiningRecords />
        </>
      )}
      <small>Cargo counted on arrival home, before storage limits.</small>
    </div>
  );
}

function MiningRecords() {
  const [records, setRecords] = useState<
    { name: string | null; mine: boolean; haul: number; best: number }[]
  >([]);
  useEffect(() => {
    api
      .get("/statistics/miners")
      .then((r) => setRecords(r.data.data))
      .catch(() => setRecords([]));
  }, []);
  if (!records?.length) return null;
  const best = records[0].best ?? 0;
  return (
    <>
      <div>
        Best day<strong>{fmt(best)}</strong>
      </div>
      <small>
        {best >= 100000
          ? "★ Industrialist · 100,000 in one day"
          : best
            ? "★ First haul · Next goal 100,000 in a day"
            : "First haul · Bring home ore to unlock"}
      </small>
      {records.length > 1 && <small>Top miners today · UTC</small>}
      {records.slice(1).map((r, i) => (
        <div key={i}>
          <span>
            {i + 1}. {r.mine ? "You" : r.name || "Commander"}
          </span>
          <strong>{fmt(r.haul)}</strong>
        </div>
      ))}
    </>
  );
}
