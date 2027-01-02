import { ImpactTime, PlanetNightDefense, useUniverseTime } from "@/components/game/NightDefense";
import { isNight } from "@/lib/night";
import { ModelImage } from "@/components/game/ModelImage";
import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronDown,
  Crosshair,
  Plus,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Swords,
} from "lucide-react";
import api from "@/lib/api";
import { shipArt } from "@/lib/shipArt";
import { duration, formatNumber as fmt } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import type { Intel } from "./Scanning";
import type { ActiveConquest } from "./conquest";
import { Modal } from "./empire/shared";
import {
  counts,
  deployable,
  readIntel,
  sum,
  type CombatMission,
  type Counts,
  type Opposition,
  type Prediction,
  type Specs,
} from "./battlePlan";
import "./battlePlan.css";

type Orbit = ActiveConquest & {
  fleets: { ships: { type: string; count: number }[] }[];
  conquestPoints: number;
  conquestPointsRequired: number;
};

type Props = {
  target?: string;
  mission: CombatMission;
  selected: Counts;
  config: Specs;
  available?: Counts;
  choose?: (ships: Counts) => void;
  flight: number;
  active: boolean;
  neutral: boolean;
  own?: boolean;
  lastStand?: boolean;
  draft?: Opposition;
  expedition?: (draft?: Opposition) => ReactNode;
  distance?: number;
  waveSeconds?: number[];
  mapOrder?: boolean;
  waves?: Counts[];
  children?: (result?: Prediction) => ReactNode;
};

function useIntelligence(target: string | undefined, active: boolean, conquer: boolean) {
  const [intel, setIntel] = useState<Intel>();
  const [orbit, setOrbit] = useState<Orbit>();
  const [lastStand, setLastStand] = useState(false);
  const [loading, setLoading] = useState(!!target);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!target) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const { data } = await api.get(
          active ? "/conquest/status/" + target : "/map/objects/" + target + "/report",
          {
            signal: controller.signal,
            params: conquer ? { plan: "conquest" } : undefined,
          },
        );
        if (controller.signal.aborted) return;
        const report = data.data;
        if (active) setOrbit(report ?? undefined);
        else if (report?.data) setIntel({ ...report.data, createdAt: report.createdAt });
        else setIntel(undefined);
        setFailed(active && !report);
        setLastStand(!!data.lastStand);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    const interval = setInterval(
      () => {
        if (document.hidden) return;
        setNow(Date.now());
        void load();
      },
      active ? 10000 : 30000,
    );
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [active, target, conquer]);
  return { intel, orbit, lastStand, loading, failed, now };
}

function Age({ stamp, now }: { stamp?: string; now: number }) {
  if (!stamp) return null;
  const m = Math.max(0, Math.floor((now - Date.parse(stamp)) / 60000));
  return (
    <time dateTime={stamp} title={new Date(stamp).toLocaleString()} data-old={m >= 60}>
      {m < 1
        ? "Just now"
        : (m < 60 ? m + "m" : m < 1440 ? Math.floor(m / 60) + "h" : Math.floor(m / 1440) + "d") +
          " ago"}
    </time>
  );
}

function Quantity({
  label,
  value,
  max,
  set,
}: {
  label: string;
  value: number;
  max: number;
  set: (n: number) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      aria-label={label}
      placeholder="0"
      value={value || ""}
      onChange={(e) => set(Math.max(0, Math.min(max, Math.floor(+e.target.value))))}
    />
  );
}

function Units({
  config,
  values,
  set,
  attacker,
}: {
  config: Specs;
  values: Counts;
  set: (ships: Counts) => void;
  attacker?: boolean;
}) {
  const classes = Object.entries(config);
  const utility = classes.filter(([, ship]) => !ship.offense);
  const parked = utility.reduce((n, [type]) => n + (values[type] ?? 0), 0);
  const [expanded, setExpanded] = useState(parked > 0);
  const rows = (items: typeof classes) => (
    <div className="bp-inputs bp-ships">
      {items.map(([type, ship]) => (
        <label key={type}>
          <ModelImage src={shipArt(type)} alt="" />
          <span>{type === "EXCAVATOR" ? "Excavator" : ship.name}</span>
          <Quantity
            label={(attacker ? "Attacking " : "Defending ") + ship.name}
            value={values[type] || 0}
            max={10000000}
            set={(n) => {
              const next = { ...values };
              if (n) next[type] = n;
              else delete next[type];
              set(next);
            }}
          />
        </label>
      ))}
    </div>
  );
  return (
    <>
      {rows(classes.filter(([, ship]) => ship.offense > 0))}
      {!attacker && utility.length > 0 && (
        <details open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary>
            Stationed utility ships · {fmt(parked)} <ChevronDown />
          </summary>
          {rows(utility)}
        </details>
      )}
    </>
  );
}

function Defenses({
  config,
  value,
  change,
  raid,
  surface,
}: {
  config: Specs;
  value: Opposition;
  change: (v: Opposition) => void;
  raid: boolean;
  surface: boolean;
}) {
  return (
    <>
      <Units
        config={config}
        values={value.defenders}
        set={(defenders) => change({ ...value, defenders })}
      />
      {(surface || raid) && (
        <div className="bp-inputs">
          {surface && (
            <label>
              <span>Planetary defense</span>
              <Quantity
                label="Planetary defense level"
                value={value.defenseLevel}
                max={20}
                set={(defenseLevel) => change({ ...value, defenseLevel })}
              />
            </label>
          )}
          {raid && (
            <label>
              <span>Shield generator</span>
              <Quantity
                label="Shield level"
                value={value.shieldLevel}
                max={25}
                set={(shieldLevel) => change({ ...value, shieldLevel })}
              />
            </label>
          )}
        </div>
      )}
      {raid && (
        <details>
          <summary>
            Resources at target <ChevronDown />
          </summary>
          <div className="bp-inputs">
            {(["titanium", "silicate", "isotope"] as const).map((key) => (
              <label key={key}>
                <span className="capitalize">{key}</span>
                <Quantity
                  label={"Target " + key}
                  value={value.stock?.[key] ?? 0}
                  max={2147483647}
                  set={(n) =>
                    change({
                      ...value,
                      stock: { titanium: 0, silicate: 0, isotope: 0, ...value.stock, [key]: n },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

// The server owns combat, cargo, occupation and suggestion rules. Send only the
// visible or explicitly assumed units, never fetch a defender's private roster.
function useSimulation(body: string, choose?: Props["choose"], period = "") {
  const key = body + period;
  const [answer, setAnswer] = useState<{ key: string; result?: Prediction; error?: string }>();
  useEffect(() => {
    if (!body) return;
    const controller = new AbortController();
    const request = JSON.parse(body);
    const timer = setTimeout(
      async () => {
        try {
          const { data } = await api.post<{ data: Prediction }>("/fleet/simulate", request, {
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const result = data.data;
          if (request.suggest) {
            if (!result.suggestion || !sum(result.suggestion)) {
              setAnswer({ key, error: "No suitable ships are stationed here." });
              return;
            }
            choose?.(result.suggestion);
          }
          setAnswer({ key, result });
        } catch (e: any) {
          if (!controller.signal.aborted)
            setAnswer({ key, error: e.response?.data?.error ?? "Simulation unavailable." });
        }
      },
      request.suggest ? 0 : 180,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [body, choose, key]);
  return answer?.key === key ? answer : undefined;
}

export function PirateForecast({
  site,
  selected,
  config,
  flight,
}: {
  site: import("./Frontier").FrontierSite;
  selected: Counts;
  config: Specs;
  flight: number;
}) {
  const defenders = pirateGuards(site);
  const reply = useRaidEstimate(site, selected);
  if (!sum(selected)) return null;
  if (!reply?.result) return <small>{reply?.error ?? "Calculating losses…"}</small>;
  return (
    <Forecast
      result={reply.result}
      mission="ATTACK"
      selected={selected}
      defenders={defenders}
      flight={flight}
      active={false}
      config={config}
      multi={false}
    />
  );
}
function pirateGuards(
  site: Pick<import("./Frontier").FrontierSite, "fighters" | "sentinels" | "bulwarks">,
) {
  return { FIGHTER: site.fighters, SENTINEL: site.sentinels, BULWARK: site.bulwarks ?? 0 };
}
export function useRaidEstimate(
  site: Parameters<typeof pirateGuards>[0] & { loot?: import("./battlePlan").Stock },
  selected: Counts,
) {
  const defenders = pirateGuards(site);
  return useSimulation(
    sum(selected)
      ? JSON.stringify({
          mission: "ATTACK",
          pirate: true,
          active: false,
          neutral: true,
          lastStand: false,
          ships: selected,
          defenders,
          defenseLevel: 0,
          shieldLevel: 0,
          stock: site.loot,
        })
      : "",
  );
}

function Forecast({
  result: r,
  mission,
  selected,
  defenders,
  flight,
  active,
  config,
  multi,
}: {
  result: Prediction;
  mission: CombatMission;
  selected: Counts;
  defenders: Counts;
  flight: number;
  active: boolean;
  config: Specs;
  multi: boolean;
}) {
  const guard = mission === "SUPPORT" && !active;
  const hold = mission === "HOLD";
  const battle = !guard && !hold;
  const verdict = guard
    ? "Guard · 30 min"
    : hold
      ? "Reinforcement"
      : r.draw
        ? multi
          ? "Final wave drew"
          : "Draw · both fleets lost"
        : r.attackerWon
          ? "Victory"
          : "Defeat";
  const losses = sum(selected) - sum(r.attackerRemaining);
  const opposed = sum(r.projectedDefenders ?? defenders);
  const enemyLosses = opposed - sum(r.defenderRemaining);
  const stats = battle
    ? [
        ["Your losses", fmt(losses) + " / " + fmt(sum(selected))],
        ["Enemy losses", fmt(enemyLosses) + " / " + fmt(opposed)],
      ]
    : [];
  if (r.raid) {
    stats.push(
      ["Round trip", duration(2 * flight)],
      ["Cargo home", fmt(sum(r.loot ?? {}))],
      ["Replacements", fmt(r.raid.replacement)],
      ["Est. profit", fmt(r.raid.profit)],
    );
  } else if (mission === "ATTACK") {
    stats.push(["Cargo room", fmt(r.cargo)]);
    if (r.loot) stats.push(["Est. loot", fmt(sum(r.loot))]);
    if (r.profit != null) stats.push(["Est. profit", fmt(r.profit)]);
  }
  if (mission === "CONQUER" || !battle) stats.push(["Strength", fmt(r.occupation)]);
  if (r.siege && r.siege.damage > 0) stats.push(["After volley", fmt(r.siege.afterVolley)]);
  return (
    <div className="bp-result">
      <div className="bp-row">
        <strong
          data-outcome={!battle ? undefined : r.draw ? "draw" : r.attackerWon ? "win" : "loss"}
        >
          {battle && "Est. "}
          {verdict}
        </strong>
        {battle && !multi && (
          <span className="bp-power">
            <Crosshair /> {fmt(r.totalAttackerOffense)} <span>vs</span> <Shield />{" "}
            {fmt(r.totalDefenderDefense)}
          </span>
        )}
        {r.siege && (
          <strong data-outcome={r.siege.failing ? "loss" : "win"}>
            {r.siege.failing
              ? "Siege likely to collapse"
              : "Capture in ~" + duration(r.siege.estimatedMinutesRemaining * 60 + flight)}
          </strong>
        )}
      </div>
      <dl>
        {stats.map(([label, amount]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd
              className={
                label === "Est. profit" && r.raid
                  ? r.raid.profit < 0
                    ? "text-red-300"
                    : "text-teal-300"
                  : undefined
              }
            >
              {amount}
            </dd>
          </div>
        ))}
      </dl>
      {r.raid && (
        <small>
          {r.raid.field
            ? `Public wreck · ${fmt(r.raid.field)} materials, excluded from profit`
            : r.raid.salvage
              ? `Cargo includes ${fmt(r.raid.salvage)} salvaged materials.`
              : r.attackerWon
                ? "Spare cargo space can recover salvage."
                : "No cargo recovered."}
        </small>
      )}
      {battle && (
        <details>
          <summary>
            Survivors{r.loot && " & loot"} <ChevronDown />
          </summary>
          {(
            [
              ["Your fleet", r.attackerRemaining],
              ["Enemy fleet", r.defenderRemaining],
            ] as const
          ).map(([label, ships]) => (
            <p key={label}>
              <b>{label}</b>{" "}
              {Object.entries(ships)
                .filter(([, n]) => n > 0)
                .map(([k, n]) => fmt(n) + " " + (config[k]?.name ?? k))
                .join(" · ") || "None"}
            </p>
          ))}
          {r.loot && (
            <p>
              <b>Loot</b> {fmt(r.loot.titanium)} titanium · {fmt(r.loot.silicate)} silicate ·{" "}
              {fmt(r.loot.isotope)} isotope
            </p>
          )}
        </details>
      )}
    </div>
  );
}

export function SiegePlanner({
  target,
  mission,
  selected,
  config,
  available,
  choose,
  flight,
  active,
  neutral,
  own,
  lastStand,
  draft,
  expedition,
  waves,
  waveSeconds,
  mapOrder,
  distance,
  children,
}: Props) {
  const practice = !target;
  const universeTime = useUniverseTime();
  const [practiceHour, setHour] = useState<number>();
  const conquer = mission === "CONQUER";
  const raid = mission === "ATTACK";
  const guard = mission === "SUPPORT" && !active;
  const hold = mission === "HOLD";
  const relief = mission === "SUPPORT" && active;
  const battle = !guard && !hold;
  const [custom, change] = useState<Opposition | undefined>(draft);
  const [editing, edit] = useState(practice);
  const [requested, request] = useState("");
  const {
    intel,
    orbit,
    lastStand: last,
    loading,
    failed,
    now,
  } = useIntelligence(guard ? undefined : target, active, conquer);
  const scan = readIntel(intel);
  const occupying = counts(orbit?.fleets.flatMap((f) => f.ships) ?? []);
  const field =
    custom ??
    (active
      ? {
          defenders: relief ? occupying : {},
          defenseLevel: orbit?.defenseLevel ?? 0,
          shieldLevel: 0,
        }
      : scan.opposition);
  const manual = !!custom || practice;
  const unknown =
    !manual &&
    battle &&
    !active &&
    (!scan.garrison || ((!neutral || (raid && !!scan.stocks)) && !scan.defenses));
  const ready = !loading && !unknown && (!active || (!!orbit && !failed));
  const finalPlanet = !neutral && (lastStand ?? orbit?.lastStand ?? last);
  const flightSeconds = Number.isFinite(flight) ? Math.min(1e9, Math.max(0, Math.ceil(flight))) : 0;
  const missingColony = conquer && selected.COLONY_SHIP !== 1;
  const needsEscort =
    conquer &&
    !neutral &&
    !missingColony &&
    Object.entries(selected).reduce(
      (total, [type, n]) =>
        total + (config[type]?.offense ? n * (config[type].cost?.population ?? 0) : 0),
      0,
    ) < 10;
  const canEstimate = sum(selected) > 0 && !missingColony;
  const impactSeconds = waveSeconds ?? [flightSeconds];
  const period =
    !neutral && (raid || conquer)
      ? impactSeconds.map((s) => Number(isNight(universeTime + s * 1000))).join("")
      : "";
  const setup = {
    mission,
    flightSeconds,
    waveSeconds,
    distance,
    practiceHour,
    active,
    neutral,
    lastStand: finalPlanet,
    ...(waves ? { waves } : { ships: selected }),
    defenders: field.defenders,
    defenseLevel: neutral || (relief && manual) ? 0 : field.defenseLevel,
    shieldLevel: raid ? field.shieldLevel : 0,
    stock: raid ? (field.stock ?? undefined) : undefined,
    ...(active &&
      orbit && {
        holding: hold ? occupying : undefined,
        conquestPoints: orbit.conquestPoints ?? undefined,
        conquestPointsRequired: orbit.conquestPointsRequired ?? undefined,
        nextTickAt: orbit.nextTickAt ?? undefined,
        defenseCarry: manual ? 0 : (orbit.defenseCarry ?? undefined),
      }),
  };
  const key = JSON.stringify(setup);
  const suggesting = requested === key;
  const payload = !ready
    ? ""
    : suggesting
      ? JSON.stringify({ ...setup, suggest: true, available })
      : canEstimate
        ? key
        : "";
  const reply = useSimulation(payload, choose, practiceHour == null ? period : "");
  useEffect(() => {
    if (requested && (!suggesting || reply?.result)) request("");
  }, [requested, suggesting, reply]);
  const late =
    reply?.result?.endedBeforeArrival ??
    (!!orbit && universeTime + flightSeconds * 1000 >= Date.parse(orbit.resolutionAt));
  const label = guard
    ? "Guard duty"
    : relief
      ? own
        ? "Break siege"
        : "Support defender"
      : hold
        ? "Reinforce attacker"
        : raid
          ? "Raid forecast"
          : neutral
            ? "Settlement"
            : "Conquest forecast";
  return (
    <>
      <section className="battle-plan" aria-label="Battle planner">
        <div className="bp-row">
          <div className="bp-title">
            <Swords /> {practice ? "Defenders" : label}
            {!practice && <WikiLink topic={raid ? "fleet" : "conquest"} />}
          </div>
          <div className="bp-actions">
            {expedition?.(custom)}
            {choose && !!available && sum(available) > 0 && (
              <button
                type="button"
                className="bp-suggest"
                disabled={!ready || (suggesting && !reply)}
                onClick={() => request(key)}
              >
                <Plus /> {suggesting && !reply ? "Choosing…" : "Suggest fleet"}
              </button>
            )}
          </div>
        </div>
        {practice ? (
          <label className="bp-row">
            Impact time
            <select
              className="control"
              value={practiceHour ?? ""}
              onChange={(e) => setHour(e.target.value === "" ? undefined : Number(e.target.value))}
            >
              <option value="">
                Now · {isNight(universeTime) ? "Night defense +100%" : "Daytime"}
              </option>
              <option value="12">12:00 UTC · Daytime</option>
              <option value="22">22:00 UTC · Night defense +100%</option>
            </select>
          </label>
        ) : (
          !neutral &&
          (raid || conquer) &&
          (mapOrder ? (
            <PlanetNightDefense seconds={canEstimate && !needsEscort ? impactSeconds : []} />
          ) : canEstimate && (
            period.includes("1") && period.includes("0") ? (
              <p>Mixed arrivals · Night defense +100% on marked waves.</p>
            ) : (
              <ImpactTime now={universeTime} seconds={flightSeconds} />
            )
          ))
        )}
        {guard && <p>Defend for 30 minutes from arrival. Survivors return home automatically.</p>}
        {conquer && (
          <p>
            One Colony Ship deploys on victory.
            {!neutral && " Send at least 10 military strength."}
            {finalPlanet && " Last planet · Double duration."}
          </p>
        )}
        {loading ? (
          <p>Checking intelligence…</p>
        ) : active ? (
          failed || !orbit ? (
            <p role="alert">Siege unavailable. Check the planet before sending.</p>
          ) : (
            <p>
              {fmt(orbit.totalHoldingPopulation)} strength in orbit · {fmt(orbit.progress)}% control
              {hold
                ? " · Reinforcements join the occupation."
                : " · Fight the occupiers without looting."}
              {waves && " Estimated at first arrival."}
            </p>
          )
        ) : (
          !guard &&
          !practice && (
            <>
              <div className="bp-intel">
                <span>
                  Garrison{" "}
                  <b>
                    {scan.garrison ? fmt(sum(scan.opposition.defenders)) + " ships" : "unknown"}
                  </b>
                  <Age stamp={scan.garrison} now={now} />
                </span>
                {(!neutral || raid) && (
                  <span>
                    {!neutral && (
                      <>
                        Defense{" "}
                        <b>{scan.defenses ? "Lv. " + scan.opposition.defenseLevel : "unknown"}</b>
                      </>
                    )}
                    {raid && (
                      <>
                        {!neutral && " · "}Shield{" "}
                        <b>{scan.defenses ? "Lv. " + scan.opposition.shieldLevel : "unknown"}</b>
                      </>
                    )}
                    <Age stamp={scan.defenses} now={now} />
                  </span>
                )}
                {raid && (
                  <span>
                    Stock <b>{scan.stocks ? fmt(sum(scan.opposition.stock!)) : "unknown"}</b>
                    <Age stamp={scan.stocks} now={now} />
                  </span>
                )}
              </div>
              {failed && <p role="alert">Couldn’t refresh scan data.</p>}
            </>
          )
        )}
        {battle && !loading && (!active || orbit) && (
          <>
            {!practice && (
              <div className="bp-row">
                <button type="button" aria-expanded={editing} onClick={() => edit(!editing)}>
                  <SlidersHorizontal /> {editing ? "Hide defenses" : "Edit defenses"}
                </button>
                {custom ? (
                  <button type="button" onClick={() => change(undefined)}>
                    <RotateCcw /> {active ? "Use orbit" : "Reset to intel"}
                  </button>
                ) : (
                  unknown && (
                    <button type="button" onClick={() => change(field)}>
                      Set unknowns to zero
                    </button>
                  )
                )}
              </div>
            )}
            {editing && (
              <Defenses
                config={config}
                raid={raid}
                value={field}
                change={change}
                surface={!neutral && !active}
              />
            )}
            {unknown && (
              <p>Scan the planet or enter an estimate. Blank defense values count as zero.</p>
            )}
            {manual && !practice && (
              <p className="bp-caution">
                Custom estimate · {fmt(sum(field.defenders))} defending ships
                {!neutral && !active && " · Defense " + field.defenseLevel}
                {raid && " · Shield " + field.shieldLevel}
              </p>
            )}
          </>
        )}
        <div aria-live="polite">
          {needsEscort && <p className="bp-caution">Cannot dispatch below 10 military strength.</p>}
          {late ? (
            <p className="bp-caution">Siege expected to end before arrival.</p>
          ) : reply?.error ? (
            <p role="alert">{reply.error}</p>
          ) : reply?.result && !suggesting ? (
            <Forecast
              result={reply.result}
              selected={selected}
              defenders={field.defenders}
              mission={mission}
              active={active}
              flight={flightSeconds}
              config={config}
              multi={!!waves}
            />
          ) : payload ? (
            <p>Simulating…</p>
          ) : (
            ready &&
            battle &&
            !missingColony && <p>Choose ships to see estimated losses{raid && " and cargo"}.</p>
          )}
        </div>
      </section>
      {children?.(late ? undefined : reply?.result)}
    </>
  );
}

export function BattleSimulator({ config, inventory }: { config: Specs; inventory: Counts }) {
  const [open, show] = useState(false);
  const [conquer, setConquer] = useState(false);
  const [last, setLast] = useState(false);
  const [ships, choose] = useState<Counts>({});
  const mission = conquer ? "CONQUER" : "ATTACK";
  const attackers = Object.fromEntries(
    Object.entries(ships).filter(([type]) => config[type]?.offense > 0),
  );
  const available = Object.fromEntries(
    Object.entries(inventory).filter(([type]) => deployable(type, mission, config)),
  );
  return (
    <>
      <button className="bp-open" onClick={() => show(true)}>
        <Swords /> Battle simulator
      </button>
      {open && (
        <Modal title="Battle simulator" close={() => show(false)}>
          <div className="bp-practice">
            <p>
              Practice with any warships. Suggestions use ships stationed on your planet. No fleet
              will launch.
            </p>
            <div className="bp-actions">
              <button aria-pressed={!conquer} onClick={() => setConquer(false)}>
                Raid
              </button>
              <button aria-pressed={conquer} onClick={() => setConquer(true)}>
                Conquest
              </button>
              {conquer && (
                <label>
                  <input
                    type="checkbox"
                    checked={last}
                    onChange={(e) => setLast(e.target.checked)}
                  />{" "}
                  Last planet
                </label>
              )}
            </div>
            <div className="bp-title">
              <Crosshair /> Attackers {conquer && " + 1 Colony Ship"}
            </div>
            <Units config={config} values={ships} set={choose} attacker />
          </div>
          <SiegePlanner
            config={config}
            mission={mission}
            neutral={false}
            active={false}
            selected={conquer ? { ...attackers, COLONY_SHIP: 1 } : attackers}
            choose={choose}
            available={available}
            flight={0}
            lastStand={conquer && last}
          />
        </Modal>
      )}
    </>
  );
}
