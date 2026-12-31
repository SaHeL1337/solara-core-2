import {Achievements, Crest, History, ServiceTotals, type Records} from "./ServiceRecord";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowUpRight,
  Crosshair,
  ChevronLeft,
  ChevronRight,
  Trophy,
  Search,
  Bot,
  Globe2,
  UserRound,
} from "lucide-react";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { planetImage, type PlanetType } from "@/lib/planets";
import { formatNumber as fmt } from "@/lib/utils";
import { Movement, titles, type Category } from "./Highscores";
import { Rename } from "./Names";
import "./profile.css";

type Score = {
  category: Category;
  score: number;
  rank: number | null;
  previousRank: number | null;
  updatedAt: string;
};
type ProfileData = {
  key: string;
  mine: boolean;
  npc: boolean;
  playerClass: string;
  defeated: boolean;
  joined: string;
  records: Records;
  name: string;
  planets: { id: string; name: string; x: number; y: number; planetType: PlanetType }[];
  scores: Score[];
};
const points: Category[] = ["all", "buildings", "units", "research", "planets"];
const activity: Category[] = ["mining", "raids", "launches", "flux"];

function Rankings({ data }: { data: ProfileData }) {
  const scores = new Map(data.scores.map((s) => [s.category, s]));
  function group(label: string, keys: Category[]) {
    return (
      <>
        <div className="profile-cols">
          <strong>{label}</strong>
          <span>Rank</span>
          <span title="Change since yesterday">Change</span>
          <span>Score</span>
        </div>
        {keys.map((k) => {
          const row = scores.get(k);
          return (
            <Link
              key={k}
              className="profile-score"
              to={"/highscores?category=" + k + "&q=" + encodeURIComponent(data.name)}
            >
              <span>{titles[k]}</span>
              <strong>{row?.rank ? "#" + fmt(row.rank) : "—"}</strong>
              {row ? <Movement row={row} /> : <span>—</span>}
              <span>{row ? fmt(row.score) : "—"}</span>
            </Link>
          );
        })}
      </>
    );
  }
  return (
    <section className="profile-section">
      <h2>
        <Trophy /> Highscores
      </h2>
      {data.scores.length ? (
        <>
          {group("Empire", points)}
          {group("Today · UTC", activity)}
          <footer>
            Compared with yesterday · Updated{" "}
            {new Date(data.scores[0].updatedAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </footer>
        </>
      ) : (
        <p>First scores will appear after the next update, within five minutes.</p>
      )}
    </section>
  );
}

function Worlds({ data, reload }: { data: ProfileData; reload: () => void }) {
  const { selectPlanet } = useGame();
  const [query, filter] = useState("");
  const [page, go] = useState(0);
  const limit = 12;
  const list = data.planets.filter((p) =>
    (p.name + " " + p.x + "," + p.y + " " + p.planetType)
      .toLowerCase()
      .includes(query.toLowerCase().trim().replace(/,\s*/, ",")),
  );
  const pages = Math.ceil(list.length / limit);
  const index = Math.max(0, Math.min(pages - 1, page));
  return (
    <section className="profile-section">
      <h2>
        <Globe2 /> Planets <span>{fmt(data.planets.length)}</span>
      </h2>
      {data.planets.length > limit && (
        <label className="profile-filter">
          <Search size={16} />
          <input
            aria-label="Find a planet"
            placeholder="Name, type or coordinates"
            value={query}
            onChange={(e) => {
              filter(e.target.value);
              go(0);
            }}
          />
        </label>
      )}
      {!list.length && <p>No planets found.</p>}
      {list.slice(index * limit, (index + 1) * limit).map((p) => {
        const map = "/map?x=" + p.x + "&y=" + p.y;
        return (
          <div key={p.id} className="profile-world">
            <Link
              to={data.mine ? "/dashboard" : map}
              onClick={() => {
                if (data.mine) selectPlanet(p.id);
              }}
            >
              <img width="54" height="54" src={planetImage(p.planetType)} alt="" />
              <span>
                {p.name}
                <small>{p.planetType.toLowerCase()} world</small>
              </span>
            </Link>
            {data.mine && <Rename name={p.name} planetId={p.id} onSaved={reload} />}
            <Link className="profile-coords" to={map} aria-label={"Show " + p.name + " on the map"}>
              <Crosshair size={15} /> [{p.x}, {p.y}]
            </Link>
          </div>
        );
      })}
      {pages > 1 && (
        <footer>
          <button aria-label="Previous planets" disabled={!index} onClick={() => go(index - 1)}>
            <ChevronLeft />
          </button>
          {index + 1} / {pages}
          <button
            aria-label="Next planets"
            disabled={index >= pages - 1}
            onClick={() => go(index + 1)}
          >
            <ChevronRight />
          </button>
        </footer>
      )}
    </section>
  );
}

export default function Profile() {
  const { key } = useParams();
  const [data, set] = useState<ProfileData>();
  const [error, fail] = useState(false);
  const [version, refresh] = useState(0);
  const reload = () => refresh((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await api.get<ProfileData>(
          "/users/profile" + (key ? "/" + encodeURIComponent(key) : ""),
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          set(data);
          fail(false);
        }
      } catch {
        if (!controller.signal.aborted) fail(true);
      }
    }
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [key, version]);
  if (error)
    return (
      <p>
        Profile unavailable.{" "}
        <button className="control" onClick={reload}>
          Try again
        </button>
      </p>
    );
  if (!data || (key && data.key !== key)) return <p>Loading profile…</p>;
  const all = data.scores.find((s) => s.category === "all");
  return (
    <div className="profile">
      <header className={"profile-banner " + data.playerClass}>
        <Crest identity={data.key} role={data.playerClass} />
        <div className="profile-identity">
          {data.npc ? (
            <Link className="profile-kind" to="/wiki/map#bot-commanders">
              <Bot size={17} /> Bot commander <ArrowUpRight size={15} />
            </Link>
          ) : (
            <span className="profile-kind">
              <UserRound size={16} />
              {data.mine ? "My profile" : "Human commander"}
            </span>
          )}
          <div className="profile-name">
            <h1>{data.name}</h1>
            {data.mine && <Rename name={data.name} label onSaved={reload} />}
          </div>
          <span>
            {data.playerClass} · {fmt(data.planets.length)}{" "}
            {data.planets.length === 1 ? "planet" : "planets"}
          </span>
          <small>{data.defeated ? "Eliminated" : data.joined > "1970-01-01" && "Command established "+new Date(data.joined).toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"})}</small>
        </div>
        {all && (
          <Link className="profile-overall" to={"/highscores?q=" + encodeURIComponent(data.name)}>
            <Trophy size={20} />
            <span>
              <strong>{all.rank ? "#" + fmt(all.rank) : "Unranked"}</strong> {fmt(all.score)} points
            </span>
          </Link>
        )}
      </header>
      <ServiceTotals data={data.records}/>
      <div className="profile-content">
        <div className="profile-stack">
          {!data.defeated && <Worlds data={data} reload={reload} />}
          <Achievements data={data.records} identity={data.key}/>
        </div>
        <div className="profile-stack">
          {!data.defeated && <Rankings data={data} />}
          <History key={data.key} identity={data.key}/>
        </div>
      </div>
    </div>
  );
}
