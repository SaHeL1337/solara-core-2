import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpenText,
  ChevronRight,
  ChevronLeft,
  Flag,
  Medal,
  Orbit,
  Shield,
  Skull,
  Target,
  Trophy,
  Swords,
} from "lucide-react";
import { emblem, headline, impact, type Story } from "./ChronicleBrief";
import { formatNumber as fmt } from "@/lib/utils";
import api from "@/lib/api";

const titles = {
  battles: "Biggest battles",
  victories: "Biggest victories",
  raids: "Biggest raids",
  pirates: "Pirate hunters",
  sieges: "Greatest sieges",
  wormholes: "Wormhole closures",
};
type Honor = { id: string; name: string; ranks: { category: keyof typeof titles; rank: number }[] };
export type Records = {
  voyages?:{count:number;materials:number;flux:number;best:number;bestFlux:number};
  captures: number;
  eliminations: number;
  closures: number;
  pirates: number;
  defenses: number;
  best: Partial<
    Record<
      | "victory"
      | "raid"
      | "destruction"
      | "defense"
      | "pirate"
      | "capture"
      | "elimination"
      | "rift",
      Story
    >
  >;
  honors: Honor[];
};
const report = (r: { id: string }) => "/chronicle/" + r.id;
const date = (s: string) =>
  new Date(s).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

// A personal insignia derived from the permanent public profile key.
export function Crest({ identity, role }: { identity: string; role: string }) {
  const tint = ["#80d9cb", "#f9bf6e", "#82bfdc", "#e8a9a0", "#c1ade6"][
    parseInt(identity.slice(0, 4), 16) % 5
  ];
  const glyph =
    role === "Harvester"
      ? "M31 58 45 34 52 46 43 61ZM46 66 63 36 70 48 59 66Z"
      : role === "Bastion"
        ? "M32 36 50 30 68 36 66 56 50 72 34 56ZM43 42 44 52 50 59 56 52 57 42 50 39Z"
        : "M27 64 50 27 73 64 50 54ZM40 69 50 60 60 69 50 66Z";
  return (
    <svg className="profile-crest" viewBox="0 0 100 110" aria-hidden="true" color={tint}>
      <path
        fill="#06161dee"
        stroke="currentColor"
        strokeWidth="2"
        d="M50 3 93 23 93 70 50 106 7 70 7 23Z"
      />
      <path
        fill="currentColor"
        fillOpacity=".08"
        stroke="currentColor"
        strokeOpacity=".6"
        d="M50 10 87 27 87 67 50 98 13 67 13 27Z"
      />
      <circle
        cx="50"
        cy="50"
        r="29"
        fill="none"
        stroke="currentColor"
        strokeOpacity=".55"
        strokeDasharray="1 3"
      />
      <path fill="currentColor" fillRule="evenodd" d={glyph} />
      {Array.from({ length: 7 }, (_, i) => (
        <path
          key={i}
          d={"M" + (35 + 5 * i) + " 81v" + (2 + parseInt(identity[i], 16) / 2)}
          stroke="currentColor"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}
export function ServiceTotals({ data }: { data: Records }) {
  return (
    <><div className="career-totals">
      {(
        [
          ["Planets taken", data.captures, data.best.capture, Flag],
          ["Eliminations", data.eliminations, data.best.elimination, Target],
          ["Defenses won", data.defenses, data.best.defense, Shield],
          ["Pirate victories", data.pirates, data.best.pirate, Skull],
          ["Rifts sealed", data.closures, data.best.rift, Orbit],
          ["Hall of Fame", data.honors.length, data.honors[0], Trophy],
        ] as const
      ).map(([label, n, row, Icon]) => {
        const item = (
          <>
            <Icon size={17} />
            <b>{fmt(n)}</b>
            <span>{label}</span>
          </>
        );
        return row ? (
          <Link
            key={label}
            to={label === "Hall of Fame" ? "#honors" : report(row)}
            onClick={
              label === "Hall of Fame"
                ? () => document.getElementById("honors")?.scrollIntoView()
                : undefined
            }
          >
            {item}
          </Link>
        ) : (
          <div key={label}>{item}</div>
        );
      })}
    </div>
    {!!data.voyages?.count&&<div className="flex flex-wrap gap-x-4 gap-y-1 items-center px-4 py-3 text-sm border border-border rounded bg-card">
     <strong className="text-cyan-200">Expeditions · {fmt(data.voyages.count)}</strong>
     <span>{fmt(data.voyages.materials)} materials · {fmt(data.voyages.flux)} Flux</span>
     <span className="text-muted-foreground">Best haul {fmt(data.voyages.best)} · Best Flux {fmt(data.voyages.bestFlux)}</span>
    </div>}</>
  );
}

export function Achievements({ data, identity }: { data: Records; identity: string }) {
  const { best, honors } = data;
  const items = [
    ["victory", "Biggest victory", Swords],
    ["raid", "Most profitable raid", Flag],
    ["destruction", "Largest enemy fleet destroyed", Target],
    ["defense", "Strongest defense", Shield],
    ["pirate", "Highest pirate tier", Skull],
    ["rift", "Highest wormhole level", Orbit],
  ] as const;
  return (
    <>
      <section className="profile-section">
        <h2>
          <Medal />
          Personal bests
        </h2>
        {!items.some(([k]) => best[k]) && (
          <p>
            No records yet. Defeat a pirate outpost, win a battle or help seal a wormhole to earn
            the first entry.
          </p>
        )}
        {items.map(([k, label, Icon]) => {
          const r = best[k];
          if (!r) return null;
          const value =
            k === "pirate"
              ? "Tier " + r.tier
              : k === "rift"
                ? "Level " + r.tier
                : fmt(
                    k === "raid"
                      ? r.loot - r.attackLoss
                      : k === "victory"
                        ? r.damage
                        : r.names.attacker?.key === identity
                          ? r.defenseLoss
                          : r.attackLoss,
                  );
          return (
            <Link key={k} className="career-link" to={report(r)}>
              <Icon size={19} />
              <div>
                <strong>{label}</strong>
                <small>
                  {r.name} · {date(r.ended)}
                </small>
              </div>
              <b>{value}</b>
              <ChevronRight size={16} />
            </Link>
          );
        })}
      </section>
      {!!honors.length && (
        <section className="profile-section" id="honors">
          <h2>
            <Trophy />
            Hall of Fame<span>All-time top 10</span>
          </h2>
          {honors.map((r) => (
            <Link className="career-link honor" to={report(r)} key={r.id}>
              <Medal size={22} />
              <div>
                <strong>{r.name}</strong>
                {r.ranks.map((m) => (
                  <small key={m.category}>
                    #{m.rank} · {titles[m.category]}
                  </small>
                ))}
              </div>
              <ChevronRight size={16} />
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
type History = { rows: Story[]; more: boolean };
export function History({ identity }: { identity: string }) {
  const [page, go] = useState(0);
  const [data, set] = useState<History>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    const update = () =>
      api
        .get<History>("/chronicle/commander/" + identity + "?page=" + page)
        .then(({ data }) => {
          if (active) {
            set(data);
            fail(false);
          }
        })
        .catch(() => {
          if (active) fail(true);
        });
    update();
    const timer = setInterval(() => {
      if (!document.hidden) update();
    }, 90000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [identity, page]);
  return (
    <section className="profile-section">
      <h2>
        <BookOpenText />
        Service history
        <span>
          <Link to="/chronicle">Chronicle →</Link>
        </span>
      </h2>
      {failed ? (
        <p>Reports temporarily unavailable.</p>
      ) : !data ? (
        <p>Loading reports…</p>
      ) : !data.rows.length ? (
        <p>No public reports yet. Campaigns appear 15 minutes after resolution.</p>
      ) : (
        data.rows.map((r) => {
          const Icon = emblem(r),
            opponent = r.names.attacker?.key === identity ? r.names.defender : r.names.attacker;
          const event =
            r.kind==="expedition" ? "Black hole expedition" : r.kind === "rift"
              ? "Sealed " + r.name
              : r.kind === "colony"
                ? "Settled " + r.name
                : r.name + (opponent ? " · vs " + opponent.name : "");
          return (
            <Link key={r.id} to={report(r)} className="career-link">
              <Icon size={18} />
              <div>
                <strong>{event}</strong>
                <small>
                  {date(r.ended)} · {headline(r)}
                  {impact(r) !== headline(r) ? " · " + impact(r) : ""}
                </small>
              </div>
              <ChevronRight size={16} />
            </Link>
          );
        })
      )}
      {(page > 0 || data?.more) && (
        <footer>
          <button disabled={!page} aria-label="Newer reports" onClick={() => go(page - 1)}>
            <ChevronLeft />
          </button>
          Page {page + 1}
          <button aria-label="Older reports" disabled={!data?.more} onClick={() => go(page + 1)}>
            <ChevronRight />
          </button>
        </footer>
      )}
    </section>
  );
}
