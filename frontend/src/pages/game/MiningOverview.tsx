import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Crosshair, Pickaxe } from "lucide-react";
import { TitaniumIcon, SilicateIcon, IsotopeIcon } from "@/components/ui/icons";
import api from "@/lib/api";
import { duration, formatNumber as fmt } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import { colors, grades, MiningRun, type Field, type Run } from "./Mining";
import "./conquest.css";

type Player = { mine: boolean; name: string; miners: number; excavators: number; rate: number };
type Details = {
  name: string;
  x: number;
  y: number;
  titanium: number;
  silicate: number;
  isotope: number;
  field: Omit<Field, "demand">;
  players: Player[];
  own: (Run & { origin: { name: string } | null; ships: { type: string; count: number }[] })[];
};
const materials = [
  ["titanium", TitaniumIcon, "text-chart-2"],
  ["silicate", SilicateIcon, "text-chart-3"],
  ["isotope", IsotopeIcon, "text-chart-4"],
] as const;
export default function MiningOverview() {
  const { fieldId } = useParams();
  return <FieldDetails key={fieldId} id={fieldId!} />;
}
function FieldDetails({ id }: { id: string }) {
  const [site, setSite] = useState<Details>();
  const [state, setState] = useState<"loading" | "ready" | "gone" | "failed">("loading");
  const [revision, refresh] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let disposed = false,
      timer: number;
    async function load() {
      try {
        const { data } = await api.get<{ data: Details }>("/map/objects/" + id + "/mining");
        if (disposed) return;
        setSite(data.data);
        setState("ready");
      } catch (e: any) {
        if (disposed) return;
        if (e.response?.status === 404) {
          setState("gone");
          return;
        }
        setState("failed");
      }
      timer = window.setTimeout(load, 5000);
    }
    load();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [id, revision]);
  const retry = () => refresh((n) => n + 1);
  const back = (
    <Link to="/dashboard">
      <ArrowLeft size={16} />
      Overview
    </Link>
  );
  if (!site || state === "gone")
    return (
      <div className="command conquest">
        <div className="page-title">
          <h1>Asteroid mining</h1>
          {back}
        </div>
        {state === "gone" ? (
          <div className="tools">
            This field has dispersed.
            <Link className="control primary" to="/map">
              Find another field
            </Link>
          </div>
        ) : state === "failed" ? (
          <button className="control" onClick={retry}>
            Connection lost · Retry
          </button>
        ) : (
          <p>Loading field…</p>
        )}
      </div>
    );
  const f = site.field;
  const map = "/map?x=" + site.x + "&y=" + site.y + "&field=" + id;
  const expiry = f.expiresAt ? Date.parse(f.expiresAt) : Infinity;
  const end = Math.min(f.depletion ?? Infinity, expiry);
  const forecast = f.depletedAt
    ? "Depleted"
    : !Number.isFinite(end)
      ? f.available && f.miners
        ? "Ore left after current fleets fill"
        : "No depletion expected"
      : end <= now
        ? "Updating field…"
        : (end === expiry ? "Disperses in " : "Estimated depletion in ") + duration((end - now) / 1000);
  return (
    <div className="command conquest field-page">
      <div className="page-title">
        <h1>
          Asteroid mining
          <WikiLink topic="mining" />
        </h1>
        {back}
      </div>
      {state === "failed" && <p role="alert">Connection lost. Showing the last known figures.</p>}
      <div className="field-grid">
        <section className="well">
          <div className="siege-scene">
            <img src="/assets/map/asteroid.svg" alt="" />
            <div>
              <strong style={{ color: colors[f.rarity] }}>
                {grades[f.rarity]} · {f.composition}
              </strong>
              <h2>{site.name}</h2>
              <Link to={map} className="inline-flex items-center gap-2 text-primary">
                <Crosshair size={16} />[{site.x}, {site.y}] View map
              </Link>
            </div>
          </div>
          <div className="field-stock mine-load">
            <div>
              <strong>{fmt(f.available)} ore left</strong>
              <span>{fmt(f.rate)}/min</span>
            </div>
            <progress aria-label="Ore remaining" value={f.available} max={f.initial || 1} />
            <div>
              <span>{forecast}</span>
              <span>{Math.ceil((f.available * 100) / (f.initial || 1))}% left</span>
            </div>
          </div>
          <div className="field-ores">
            {materials.map(([k, Icon, color]) => (
              <div key={k}>
                <span className="capitalize">
                  <Icon className={color + " size-4"} />
                  {k}
                </span>
                <strong>{fmt(site[k])}</strong>
              </div>
            ))}
          </div>
          {!f.depletedAt && (
            <div className="siege-action">
              <Link className="control primary" to={map}>
                <Pickaxe size={16} />
                {site.own.some((r) => r.status !== "RETURNING") ? "Send more miners" : "Send miners"}
              </Link>
            </div>
          )}
        </section>
        <div className="space-y-4">
          <section className="module">
            <h2>
              On site
              <span>
                {f.fleets} {f.fleets === 1 ? "fleet" : "fleets"} ·{" "}
                {f.miners} {f.miners === 1 ? "ship" : "ships"} ·{" "}
                {f.commanders} {f.commanders === 1 ? "commander" : "commanders"}
              </span>
            </h2>
            {!site.players.length && <p className="p-4 text-muted-foreground">No fleets on site.</p>}
            {site.players.map((p, i) => (
              <div className="field-line" key={i}>
                <div>
                  <strong className={p.mine ? "text-primary" : ""}>{p.mine ? "You" : p.name}</strong>
                  <small>
                    {[
                      p.miners && fmt(p.miners) + (p.miners === 1 ? " Miner" : " Miners"),
                      p.excavators &&
                        fmt(p.excavators) + (p.excavators === 1 ? " Excavator" : " Excavators"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </div>
                <span>{fmt(p.rate)}/min</span>
              </div>
            ))}
          </section>
          {!!site.own.length && (
            <section className="module">
              <h2>
                Your fleets<span>{site.own.length}</span>
              </h2>
              {site.own.map((r) => (
                <div className="field-run" key={r.id}>
                  <div className="field-line">
                    <strong>{r.origin?.name ?? "Home"}</strong>
                    <span>
                      {r.ships
                        .map(
                          (s) => fmt(s.count) + " × " + (s.type === "EXCAVATOR" ? "Excavator" : "Miner"),
                        )
                        .join(" · ")}
                    </span>
                  </div>
                  <MiningRun fleet={r} onRecall={retry} stopAt={end} />
                  {!!r.resources?.length && (
                    <div className="ore-counts field-cargo">
                      {materials.map(([k, Icon, color]) => (
                        <span title={k} key={k}>
                          <Icon className={color + " size-4"} />
                          {fmt(r.resources?.find((t) => t.type.toLowerCase() === k)?.amount ?? 0)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
