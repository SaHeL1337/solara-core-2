import { ModelImage } from "@/components/game/ModelImage";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Crosshair,
  Medal,
  Newspaper,
  Trophy,
} from "lucide-react";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import { shipArt } from "@/lib/shipArt";
import { Commander } from "./Commander";
import { headline, impact, emblem, type Person, type Story } from "./ChronicleBrief";
import "./chronicle.css";

const categories = {
  battles: "Biggest battles",
  victories: "Biggest victories",
  raids: "Biggest raids",
  pirates: "Pirate hunters",
  sieges: "Greatest sieges",
  wormholes: "Wormhole closures",
};
type Category = keyof typeof categories;
const criteria: Record<Category, string> = {
  battles: "Combined fleet losses in battles and sieges between commanders.",
  victories: "Enemy ships destroyed by the winning side, valued at their build cost.",
  raids: "Cargo taken from planets across all waves of a campaign.",
  pirates: "Pirate ships destroyed in one successful encounter.",
  sieges: "Total fleet losses from invasion through resolution.",
  wormholes: "Highest threat level, then largest individual contribution.",
};
const sections = {
  all: "All",
  battles: "Battles",
  conquests: "Conquests",
  pirates: "Pirates",
  wormholes: "Wormholes",
};
const periods = { today: "Today", yesterday: "Yesterday", week: "Last 7 days", all: "All time" };
type Hull = { type: string; count: number; lost: number };
type Step = {
  type: string;
  actor?: Person;
  at: string;
  attack: Hull[];
  defense: Hull[];
  attackLoss: number;
  defenseLoss: number;
  outcome?: string;
  waveNumber?: number;
  waveCount?: number;
  loot?: Record<string, number>;
  salvage?: Record<string, number>;
  debris?: number;
};
type Data = Story & {
  steps: Step[];
  origins: number;
  medals: { rank: number; category: Category }[];
  contributors: (Person & { share: number })[];
};
type Page = {
  rows: Story[];
  more?: boolean;
  summary?: {
    ships: number;
    captures: number;
    closures: number;
    eliminations: number;
    since: string;
    away: boolean;
  };
};
const date = (s: string) =>
  new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const time = (s: string) =>
  new Date(s).toLocaleTimeString([], { hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
const stamp = (s: string) => date(s) + " · " + time(s);
const distance = (r: Story) => duration((Date.parse(r.ended) - Date.parse(r.started)) / 1000);
const url = (r: Story) => "/chronicle/" + r.id;
const winner = (r: Story) =>
  ["attack", "captured"].includes(r.outcome) ? "attack" : r.outcome === "draw" ? null : "defense";
const name = (type: string) =>
  type
    .split("_")
    .map((w) => w[0] + w.slice(1).toLowerCase())
    .join(" ");
function Place({ r }: { r: Story }) {
  return (
    <Link className="cr-place" to={"/map?x=" + r.x + "&y=" + r.y}>
      <Crosshair size={14} />
      {r.name} [{r.x}, {r.y}]
    </Link>
  );
}
function Who({ person, alt }: { person?: Person; alt: string }) {
  return person?.key ? <Commander profile={person} /> : <>{alt}</>;
}
function Contest({ r }: { r: Story }) {
  if (r.kind === "rift")
    return (
      <>
        <Who person={r.leader} alt="Commander" /> led{" "}
        {r.crew === 1 ? "a solo closure" : r.crew + " commanders"}
      </>
    );
  const a = <Who person={r.names.attacker} alt="Commander" />,
    b = <Who person={r.names.defender} alt="Neutral garrison" />;
  if(r.kind==="expedition") return <>{a} found an ancient vault</>;
  if (r.kind === "colony")
    return (
      <>
        {a} settled {r.name}
      </>
    );
  if (r.kind === "pirate")
    return (
      <>
        {a} vs {r.name}
      </>
    );
  if (r.eliminated)
    return (
      <>
        {a} eliminated {b}
      </>
    );
  if (r.outcome === "captured")
    return (
      <>
        {a} took {r.name} from {b}
      </>
    );
  if (winner(r) === "defense")
    return (
      <>
        {b} held against {a}
      </>
    );
  return (
    <>
      {a} vs {b}
    </>
  );
}
function boardMetric(r: Story, category: Category) {
  if (category === "wormholes") return "Level " + r.tier + " · " + r.leader?.share + "%";
  if (category === "raids") return fmt(r.loot) + " looted";
  if (category === "victories" || category === "pirates")
    return fmt(winner(r) === "defense" ? r.attackLoss : r.defenseLoss) + " destroyed";
  return impact(r);
}
export function StoryLine({ r, rank, category }: { r: Story; rank?: number; category?: Category }) {
  const Icon = emblem(r);
  return (
    <article className={"cr-line cr-" + r.kind}>
      {rank ? (
        <strong className="cr-rank">#{rank}</strong>
      ) : (
        <time dateTime={r.ended} title={new Date(r.ended).toLocaleString()}>
          {time(r.ended)}
        </time>
      )}
      <Icon size={21} />
      <div className="cr-title">
        <strong>
          <Contest r={r} />
        </strong>
        <div>
          <Place r={r} />
          {rank && " · " + date(r.ended)}
        </div>
      </div>
      <Link className="cr-open" to={url(r)}>
        <div>
          <b>{category ? boardMetric(r, category) : impact(r)}</b>
          <small>
            {r.waves > 1 ? r.waves + (r.kind === "battle" ? " waves · " : " events · ") : ""}
            {headline(r) === impact(r) && !category ? "View report" : headline(r)}
          </small>
        </div>
        <ChevronRight size={17} />
      </Link>
    </article>
  );
}
function useLoad<T>(path: string) {
  const [state, set] = useState<{ path: string; data?: T; failed?: boolean }>();
  useEffect(() => {
    let active = true;
    const update = () =>
      api
        .get<T>(path)
        .then((r) => {
          if (active) set({ path, data: r.data });
        })
        .catch(() => {
          if (active) set({ path, failed: true });
        });
    update();
    const timer = setInterval(() => {
      if (!document.hidden) update();
    }, 90000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [path]);
  return state?.path === path ? state : undefined;
}
function Stats({ stats }: { stats: [string, string | number][] }) {
  return (
    <div className="cr-stats">
      {stats.map(([label, n]) => (
        <div key={label}>
          <strong>{typeof n === "number" ? fmt(n) : n}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}
function Board() {
  const [params, change] = useSearchParams();
  const hall = params.get("tab") === "hall",
    near = params.get("near") === "1" && !hall;
  const category = (Object.keys(categories).find((k) => k === params.get("category")) ??
    "battles") as Category;
  const period = Object.keys(periods).find((k) => k === params.get("period")) ?? "all";
  const section = Object.keys(sections).find((k) => k === params.get("section")) ?? "all";
  const page = Math.min(99999, Math.max(0, Number(params.get("page")) | 0));
  const path = hall
    ? "/chronicle/hall?category=" + category + "&period=" + period
    : "/chronicle?section=" + section + "&near=" + Number(near) + "&page=" + page;
  const state = useLoad<Page>(path),
    data = state?.data,
    s = data?.summary;
  const filter = (key: string, value: string) => {
    const q = new URLSearchParams(params);
    q.delete("page");
    q.set(key, value);
    change(q);
  };
  return (
    <>
      <header className="cr-head">
        <h1>Chronicle</h1>
        <nav>
          <Link aria-current={!hall ? "page" : undefined} to="/chronicle">
            <Newspaper size={17} />
            Timeline
          </Link>
          <Link aria-current={hall ? "page" : undefined} to="/chronicle?tab=hall">
            <Trophy size={17} />
            Hall of Fame
          </Link>
        </nav>
      </header>
      {hall ? (
        <div className="cr-hero">
          <span>Hall of Fame · Top 10</span>
          <h2>{categories[category]}</h2>
          <p>{criteria[category]}</p>
        </div>
      ) : (
        s && (
          <div className="cr-hero">
            <span>
              {s.away ? "While you were away · Since " + stamp(s.since) : "Last 24 hours"}
              {near ? " · Within 30 ly" : " · Universe"}
            </span>
            <Stats
              stats={[
                ["Ships destroyed", s.ships],
                ["Planets taken", s.captures],
                ["Commanders eliminated", s.eliminations],
                ["Wormholes sealed", s.closures],
              ]}
            />
          </div>
        )
      )}
      <div className="cr-tools">
        <nav>
          {Object.entries(hall ? periods : sections).map(([k, label]) => (
            <button
              key={k}
              aria-pressed={(hall ? period : section) === k}
              onClick={() => filter(hall ? "period" : "section", k)}
            >
              {label}
            </button>
          ))}
        </nav>
        {hall ? (
          <select
            aria-label="Record category"
            value={category}
            onChange={(e) => filter("category", e.target.value)}
          >
            {Object.entries(categories).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          <button aria-pressed={near} onClick={() => filter("near", near ? "0" : "1")}>
            <Crosshair size={16} />
            Near me · 30 ly
          </button>
        )}
      </div>
      {!state ? (
        <p role="status">Reading the archive…</p>
      ) : state.failed ? (
        <p role="alert">Couldn’t load the archive. Retrying shortly.</p>
      ) : !data?.rows.length ? (
        <div className="cr-empty">
          {hall
            ? "No qualifying records for this period."
            : "No major events here in the past seven days."}{" "}
          {near && <Link to="/chronicle">See the whole universe</Link>}
        </div>
      ) : (
        <div className="cr-list">
          {data.rows.map((r, i) => (
            <div key={r.id}>
              {!hall && (!i || date(data.rows[i - 1].ended) !== date(r.ended)) && (
                <h3>{date(r.ended)}</h3>
              )}
              <StoryLine
                r={r}
                rank={hall ? i + 1 : undefined}
                category={hall ? category : undefined}
              />
            </div>
          ))}
        </div>
      )}
      {!hall && (!!page || data?.more) && (
        <div className="cr-tools">
          <button disabled={!page} onClick={() => filter("page", String(page - 1))}>
            Newer
          </button>
          <button disabled={!data?.more} onClick={() => filter("page", String(page + 1))}>
            Older
          </button>
        </div>
      )}
      <p className="cr-note">
        {hall
          ? "Days reset at 00:00 UTC."
          : "Seven days of highlights. Nearby events are measured from all your planets."}{" "}
        Reports appear 15 minutes after the last wave or siege resolution. Losses use the cost to
        rebuild destroyed ships.
      </p>
    </>
  );
}

function combine(steps: Step[], side: "attack" | "defense") {
  const result = new Map<string, Hull>();
  for (const step of steps)
    for (const h of step[side]) {
      const unit = result.get(h.type) ?? { type: h.type, lost: 0, count: 0 };
      // Incoming fleets are new units. Orbiting fleets and repeated garrison
      // snapshots can contain the very same ships across successive waves.
      const incoming =
        side === "attack"
          ? ["Invasion", "Raid", "Pirate raid", "Reinforcement"].includes(step.type)
          : ["Relief", "Lost with colony"].includes(step.type);
      unit.count = incoming ? unit.count + h.count : Math.max(unit.count, unit.lost + h.count);
      unit.lost += h.lost;
      result.set(unit.type, unit);
    }
  return [...result.values()];
}
function Hulls({ units }: { units: Hull[] }) {
  if (!units.length) return <p>No ships deployed</p>;
  return (
    <div className="cr-hulls">
      {units.map((h) => (
        <div key={h.type}>
          <ModelImage src={shipArt(h.type)} alt="" />
          <span>{name(h.type)}</span>
          <b>{fmt(h.count)}</b>
          <small>{h.lost ? "−" + fmt(h.lost) : "—"}</small>
        </div>
      ))}
    </div>
  );
}
function Side({ r, side }: { r: Data; side: "attack" | "defense" }) {
  const attack = side === "attack",
    units = combine(r.steps, side);
  const person = attack ? r.names.attacker : r.names.defender;
  return (
    <section className="cr-side">
      <header>
        <span>{attack ? "Attacker" : "Defender"}</span>
        {winner(r) === side && <b>Victory</b>}
      </header>
      <h2>
        <Who person={person} alt={r.kind === "pirate" ? r.name : "Neutral garrison"} />
      </h2>
      <p>
        {fmt(units.reduce((n, h) => n + h.lost, 0))} lost ·{" "}
        {fmt(attack ? r.attackLoss : r.defenseLoss)} materials
      </p>
      <div className="cr-legend">
        Ships <span>Deployed</span>
        <span>Lost</span>
      </div>
      <Hulls units={units} />
    </section>
  );
}
function StepLine({ s, n }: { s: Step; n: number }) {
  const title = s.type === "Raid" ? "Wave " + n : s.type;
  const result =
    s.outcome === "draw"
      ? "Draw"
      : s.outcome === "attack"
        ? "Attacker won"
        : s.outcome === "defense"
          ? "Defender won"
          : "";
  const ore = (values?: Record<string, number>) =>
    Object.entries(values ?? {})
      .filter(([, n]) => n)
      .map(([k, n]) => fmt(n) + " " + k)
      .join(" · ");
  return (
    <details>
      <summary>
        <time>{time(s.at)}</time>
        <strong>
          {title}
          {s.waveCount ? " · Sync " + s.waveNumber + "/" + s.waveCount : ""}
        </strong>
        <span>{result}</span>
        <b>{fmt(s.attackLoss + s.defenseLoss)} lost</b>
      </summary>
      {s.actor && (
        <p>
          Sent by <Commander profile={s.actor} />
        </p>
      )}
      <div className="cr-sides">
        {(["attack", "defense"] as const).map((key) => (
          <div key={key}>
            <h3>{key === "attack" ? "Attacker" : "Defender"}</h3>
            <Hulls units={s[key]} />
          </div>
        ))}
      </div>
      {ore(s.loot) && <p>Loot · {ore(s.loot)}</p>}
      {ore(s.salvage) && <p>Salvaged · {ore(s.salvage)}</p>}
      {!!s.debris && <p>Debris · {fmt(s.debris)}</p>}
    </details>
  );
}
function Detail({ id }: { id: string }) {
  const state = useLoad<Data>("/chronicle/" + id),
    r = state?.data;
  const [copied, copy] = useState("");
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      copy("Copied");
    } catch {
      copy("Use address bar");
    }
  };
  return (
    <>
      <header className="cr-head">
        <Link to="/chronicle">
          <ArrowLeft size={17} />
          Chronicle
        </Link>
        {r && (
          <button onClick={share}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied || "Copy report link"}
          </button>
        )}
      </header>
      {state?.failed ? (
        <p role="alert">
          Report unavailable. Battles are private until 15 minutes after the campaign ends.
        </p>
      ) : !r ? (
        <p role="status">Loading report…</p>
      ) : (
        <>
          <div className="cr-hero">
            <span>
              {headline(r)} · {stamp(r.ended)}
            </span>
            <h1>
              {r.kind === "expedition"
                ? "Black hole expedition"
                : r.kind === "rift"
                  ? "Level " + r.tier + " wormhole"
                  : r.kind === "colony"
                    ? r.name + " settled"
                    : "Battle of " + r.name}
            </h1>
            <p>
              <Place r={r} />{" "}
              {r.origins > 0 && " · " + r.origins + (r.origins === 1 ? " origin" : " origins")}{" "}
              {Date.parse(r.ended) - Date.parse(r.started) > 1000 && " · " + distance(r)}
            </p>
          </div>
          {r.medals.length > 0 && (
            <div className="cr-medals">
              {r.medals.map((m) => (
                <Link key={m.category} to={"/chronicle?tab=hall&category=" + m.category}>
                  <Medal size={18} />
                  {categories[m.category]} · #{m.rank} all time
                </Link>
              ))}
            </div>
          )}
          {r.kind === "expedition" ? (
            <>
              <p className="my-4">
                <Contest r={r} /> · {r.names.route} · {r.names.condition}
              </p>
              <Stats
                stats={[
                  ["Materials recovered", r.loot],
                  ["Flux recovered", r.tier],
                ]}
              />
            </>
          ) : r.kind === "rift" ? (
            <section className="cr-list">
              <h3>Closure contributions</h3>
              {r.contributors.map((p, i) => (
                <div className="cr-share" key={i}>
                  <Who person={p} alt="Former commander" />
                  <progress max={100} value={p.share} />
                  <b>{p.share}%</b>
                </div>
              ))}
            </section>
          ) : (
            <>
              <Stats
                stats={[
                  ["Destruction", r.damage],
                  ["Ships lost", r.ships],
                  ["Loot", r.loot],
                  ["Debris created", r.debris],
                ]}
              />
              <div className="cr-sides">
                <Side r={r} side="attack" />
                <Side r={r} side="defense" />
              </div>
              {r.eliminated && (
                <p>
                  <Contest r={r} /> · Final planet captured
                </p>
              )}
              {r.steps.length > 0 && (
                <div className="cr-list">
                  <h3>
                    {r.kind === "battle"
                      ? r.steps.length + (r.steps.length === 1 ? " wave" : " waves")
                      : "Campaign log"}
                  </h3>
                  {r.steps.map((s, i) => (
                    <StepLine key={i} s={s} n={i + 1} />
                  ))}
                </div>
              )}
              <p className="cr-note">
                Material values at the time of combat. Forces include reinforcements. A Colony Ship
                used to found a settlement is excluded from losses.
              </p>
            </>
          )}
        </>
      )}
    </>
  );
}
export default function Chronicle() {
  const { id } = useParams();
  return <div className="chronicle">{id ? <Detail id={id} /> : <Board />}</div>;
}
