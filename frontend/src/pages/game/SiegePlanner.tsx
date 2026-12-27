import { useEffect, useState } from "react";
import api from "@/lib/api";
import type { Intel } from "./Scanning";
import type { Mission } from "./Fleet";
import type { ActiveConquest } from "./conquest";
import WikiLink from "@/wiki/WikiLink";

type Unit = { type: string; count: number };
type Orbit = ActiveConquest & { fleets: { ships: Unit[]; userId: string }[] };
type Selection = Record<string, number>;
type Specs = Record<
  string,
  {
    offense: number;
    offenseType: string;
    defVsFighter: number;
    defVsBattleship: number;
    cost: { population: number };
  }
>;

export function SiegePlanner({
  target,
  mission,
  ships,
  selected,
  config,
  choose,
  flight,
  active,
  neutral,
  own,
}: {
  target: string;
  mission: Mission;
  ships: Unit[];
  selected: Selection;
  config: Specs;
  choose: (ships: Selection) => void;
  flight: number;
  active: boolean;
  neutral: boolean;
  own: boolean;
}) {
  const [lastStand, setLastStand] = useState(false);
  const [intel, setIntel] = useState<Intel>();
  const [orbit, setOrbit] = useState<Orbit>();
  const settling = mission === "CONQUER";
  const guard = mission === "SUPPORT" && !active;
  const relief = active && mission === "SUPPORT";
  const reinforce = mission === "HOLD";
  useEffect(() => {
    if (guard) return;
    const controller = new AbortController();
    const load = () =>
      api
        .get(active ? "/conquest/status/" + target : "/map/objects/" + target + "/report", {
          signal: controller.signal,
          params: active ? undefined : { plan: "conquest" },
        })
        .then(({ data }) => {
          if (controller.signal.aborted) return;
          const r = data.data;
          setLastStand(!!data.lastStand);
          if (active) setOrbit(r);
          else if (r?.data) setIntel({ ...r.data, createdAt: r.createdAt });
        })
        .catch(() => {
          if (!controller.signal.aborted) setOrbit(undefined);
        });
    void load();
    const timer = active ? setInterval(load, 10000) : undefined;
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [target, active, guard]);
  const defenders = relief ? orbit?.fleets.flatMap((f) => f.ships) : intel?.shipsOnPlanet;
  const warships = ships.filter((s) => config[s.type]?.offense > 0);
  const damage = neutral
    ? 0
    : (orbit?.damage ??
      10 * (intel?.buildings?.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0));
  const military = (s: Unit) => config[s.type].cost.population;
  function estimate(pick: Selection) {
    let heavy = 0,
      light = 0;
    for (const { type } of warships) {
      const attack = (pick[type] || 0) * config[type].offense;
      if (config[type].offenseType === "BATTLESHIP") heavy += attack;
      else light += attack;
    }
    const attack = heavy + light;
    const defense = !attack
      ? 0
      : (defenders ?? []).reduce(
          (sum, s) =>
            sum +
            s.count *
              ((config[s.type]?.defVsFighter ?? 0) * light +
                (config[s.type]?.defVsBattleship ?? 0) * heavy),
          0,
        ) / (attack || 1);
    const wins = !defenders?.length || attack > defense;
    const ratio = wins ? Math.pow(defense / (attack || 1), 1.5) : 1;
    let losses = 0,
      strength = 0;
    for (const s of warships) {
      const sent = pick[s.type] || 0,
        left = Math.floor(sent * (1 - ratio));
      losses += sent - left;
      strength += left * military(s);
    }
    const initial = strength;
    let control = 0,
      minutes = 0;
    if (settling && !neutral) {
      while (control < 99.999 && strength >= 10) {
        strength -= damage;
        if (strength < 10) break;
        const duration = strength >= 100 ? 30 : strength >= 50 ? 60 : strength >= 25 ? 90 : 120;
        control += 500 / (lastStand ? duration * 2 : duration);
        minutes += 5;
      }
    }
    return {
      wins,
      losses,
      initial,
      minutes: neutral ? 5 : minutes,
      fails: !wins || (settling && !neutral && control < 99.999),
    };
  }
  const result = estimate(selected);
  function suggest() {
    const pick: Selection = {};
    if (settling && ships.some((s) => s.type === "COLONY_SHIP" && s.count)) pick.COLONY_SHIP = 1;
    // Try increasingly large escorts, preserving a reserve of each class at home.
    const sorted = [...warships].sort(
      (a, b) => config[b.type].offense / military(b) - config[a.type].offense / military(a),
    );
    const enough = () => {
      const r = estimate(pick);
      if (guard) return r.initial >= 25;
      if (reinforce)
        return r.initial >= Math.max(25, 10 + damage - (orbit?.totalHoldingPopulation ?? 0));
      if (relief) return defenders ? r.wins && r.initial >= 1 : r.initial >= 25;
      return !r.fails && r.initial >= (neutral && defenders?.length === 0 ? 0 : neutral ? 10 : 25);
    };
    for (const ship of sorted) {
      if (enough()) break;
      let lo = 0,
        hi = Math.floor(ship.count * 0.8);
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        pick[ship.type] = mid;
        if (enough()) hi = mid;
        else lo = mid + 1;
      }
      pick[ship.type] = hi;
    }
    choose(pick);
  }
  const stamp = intel?.times?.shipsOnPlanet ?? intel?.createdAt;
  const late = orbit && Date.now() + flight * 1000 >= Date.parse(orbit.resolutionAt);
  const risk = result.fails || late;
  return (
    <div className="mb-4 border-l-2 border-primary bg-panel p-3 text-sm space-y-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <strong>
          {guard
            ? "Guard for 30 min"
            : relief
              ? own
                ? "Break siege"
                : "Support defender"
              : reinforce
                ? "Reinforce " + (orbit?.initiatorName ?? "attacker")
                : neutral
                  ? "Colonize · 5 min"
                  : "Conquer · 10 strength minimum"}{" "}
          <WikiLink topic="conquest" />
        </strong>
        <button type="button" className="text-primary font-bold" onClick={suggest}>
          Suggest fleet
        </button>
      </div>
      {guard ? (
        <p>Defend against incoming raids and invasions, then fly home automatically.</p>
      ) : active ? (
        <p>
          {relief
            ? "Fight the occupiers and return without looting."
            : "Help the attacker take ownership. Survivors return when the siege ends."}{" "}
          {orbit && <> · {orbit.totalHoldingPopulation} in orbit</>}
        </p>
      ) : (
        <>
          <p>One Colony Ship deploys after victory. Defeat destroys the entire fleet.</p>
          <p className="text-muted-foreground">
            {defenders && stamp
              ? "Garrison · " +
                defenders.reduce((n, s) => n + s.count, 0) +
                " ships · " +
                Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / 60000)) +
                "m ago"
              : "Garrison unknown · Scan for military intel"}
            {!neutral && (intel?.buildings ? " · Defense " + damage + "/5 min" : " · Defense unknown")}
          </p>
        </>
      )}
      <div className={risk ? "text-primary font-bold" : "font-bold"} aria-live="polite">
        {defenders &&
          (settling || relief) &&
          (result.wins ? "~" + result.losses + " losses · " : "Likely defeat · ")}
        {result.initial} {settling && defenders ? "surviving " : ""}strength
        {settling &&
          result.wins &&
          (result.fails
            ? " · Needs more escorts"
            : " · ~" + (result.minutes + Math.ceil(flight / 60)) + " min incl. flight")}
        {late && " · May arrive too late"}
      </div>
      <small className="block text-muted-foreground">
        Suggestions leave at least 20% of warships home.{settling && " Estimates exclude unseen forces."}
        {settling && lastStand && " Last planet · Double duration included."}
      </small>
    </div>
  );
}
