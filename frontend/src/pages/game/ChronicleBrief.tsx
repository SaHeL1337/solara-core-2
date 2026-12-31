import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Flag, Orbit, Shield, Skull, Swords } from "lucide-react";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { formatNumber as fmt } from "@/lib/utils";
import "./chronicle.css";

export type Person = { name: string; key: string };
export type Story = {
  id: string;
  kind: "battle" | "siege" | "colony" | "rift" | "pirate" | "expedition";
  name: string;
  x: number;
  y: number;
  names: { attacker?: Person; defender?: Person; route?:string;condition?:string };
  started: string;
  ended: string;
  publish: string;
  outcome: string;
  eliminated: boolean;
  tier: number;
  waves: number;
  ships: number;
  attackLoss: number;
  defenseLoss: number;
  damage: number;
  loot: number;
  debris: number;
  leader?: Person & { share: number };
  crew: number;
};
export function headline(r: Story) {
  const { kind, outcome, eliminated } = r;
  if(kind==="expedition") return "Ancient vault discovered";
  if (kind === "rift") return "Wormhole sealed";
  if (kind === "colony") return "Colony established";
  if (eliminated) return "Last planet lost";
  if (outcome === "captured") return "Planet conquered";
  if (outcome === "relieved") return "Siege broken";
  if (outcome === "withdrawn") return "Siege ended · planet held";
  if (outcome === "draw") return "Stalemate";
  if (kind === "pirate") return outcome === "attack" ? "Pirates defeated" : "Pirates held";
  if (kind === "siege") return "Invasion repelled";
  return outcome === "attack" ? "Raid successful" : "Raid repelled";
}
export function emblem(r: Story) {
  return r.eliminated || r.kind === "pirate"
    ? Skull
    : r.kind === "rift" || r.kind==="expedition"
      ? Orbit
      : r.kind === "colony" || r.outcome === "captured"
        ? Flag
        : r.kind === "siege" || r.outcome === "defense"
          ? Shield
          : Swords;
}
export function impact(r: Story) {
  if(r.kind==="expedition") return fmt(r.loot)+" materials · "+fmt(r.tier)+" Flux";
  if (r.kind === "rift")
    return "Level " + r.tier + " · " + r.crew + (r.crew === 1 ? " commander" : " commanders");
  if (r.damage) return fmt(r.damage) + " destroyed";
  if (r.loot) return fmt(r.loot) + " looted";
  return headline(r);
}
type Brief = { rows: Story[]; near: string | null };
const Context = createContext<Brief & { fresh: boolean }>({ rows: [], near: null, fresh: false });
export function NewsProvider({ children }: { children: ReactNode }) {
  const { user } = useGame();
  const key = "chronicle:read:" + user?.id;
  const { pathname } = useLocation();
  const [brief, set] = useState<Brief>({ rows: [], near: null });
  const [read, seen] = useState(() => {
    try {
      return localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!document.hidden)
        api
          .get<Brief>("/chronicle/brief")
          .then((r) => {
            if (active) set(r.data);
          })
          .catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 180000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [key]);
  useEffect(() => {
    if (pathname !== "/chronicle" || !brief.near || brief.near <= read) return;
    seen(brief.near);
    try {
      localStorage.setItem(key, brief.near);
    } catch {
      /* current session only */
    }
  }, [key, brief.near, pathname, read]);
  return (
    <Context.Provider value={{ ...brief, fresh: !!brief.near && brief.near > read }}>
      {children}
    </Context.Provider>
  );
}
export function NewsDot() {
  return useContext(Context).fresh ? (
    <span className="cr-dot" title="New nearby activity" aria-label="New nearby activity" />
  ) : null;
}
export function ChronicleBrief() {
  const { rows } = useContext(Context);
  if (!rows.length) return null;
  return (
    <section className="module cr-brief">
      <h2>
        Universe activity
        <Link to="/chronicle">
          Chronicle <ArrowRight size={16} />
        </Link>
      </h2>
      {rows.map((r) => {
        const Icon = emblem(r);
        return (
          <Link key={r.id} to={"/chronicle/" + r.id}>
            <Icon size={17} />
            <div>
              <strong>
                {r.kind === "rift" ? headline(r) : r.names.attacker?.name + " · " + r.name}
              </strong>
              <small>
                {r.kind === "rift" ? impact(r) : headline(r) + (r.damage ? " · " + impact(r) : "")}
              </small>
            </div>
            <time>
              {new Date(r.ended).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </time>
          </Link>
        );
      })}
    </section>
  );
}
