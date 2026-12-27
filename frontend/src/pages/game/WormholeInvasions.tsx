import WikiLink from "@/wiki/WikiLink";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ShieldCheck, MapPin, Users, ChevronDown, Orbit, Trophy, Link2 } from "lucide-react";
import { FluxIcon } from "@/components/ui/icons";
import { formatNumber as fmt } from "@/lib/utils";
import { toast } from "sonner";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { MissionDialog } from "./MissionDialog";
import { RaidWarning, useRifts, remaining, type Rift, type Profile } from "./RiftStatus";

export default function WormholeInvasions() {
  const { state, now, failed, reload } = useRifts();
  const { selectedPlanet } = useGame();
  const [params] = useSearchParams();
  const focus = params.get("event");
  const [filter, setFilter] = useState("All");
  const [sort, setSort] = useState("distance");
  const [joining, setJoining] = useState<string>();
  const shield =
    state?.protectedUntil && Date.parse(state.protectedUntil) > now ? state.protectedUntil : null;
  const events = state?.data ?? [];
  const mission = events.find((w) => w.id === joining);
  const danger = (w: Rift) => !shield && w.colonies.length > 0;
  const visible = events
    .filter((w) => filter === "All" || (filter === "At risk" ? danger(w) : w.joined))
    .sort(
      (a, b) =>
        Number(b.id === focus) - Number(a.id === focus) ||
        Number(b.raids.some((r) => r.mine)) - Number(a.raids.some((r) => r.mine)) ||
        (sort === "threat"
          ? b.threatLevel - a.threatLevel
          : sort === "progress"
            ? b.progress - a.progress
            : a.distance - b.distance),
    );
  return (
    <div className="command breaches">
      <header className="page-title">
        <h1>
          Wormholes
          <WikiLink topic="wormholes" />
        </h1>
        {shield && (
          <span className="rift-shield">
            <ShieldCheck /> Wormhole raid protection · {remaining(shield, now)}
          </span>
        )}
      </header>
      <details className="well rift-guide">
        <summary>
          Send warships together to close rifts and earn Flux. <ChevronDown />
        </summary>
        <p>
          Threat rises every 12 hours. From level 3, raiders target nearby colonies. At level 5 the rift
          lasts another 48 hours before it fades without a payout.
        </p>
        <p>
          Military strength and time on station determine your share. 80% of the pool follows
          contribution. The other 20% is split between commanders who seal 1% or contribute at least
          1,800 strength-minutes over 10 or more minutes. Three fighters for ten minutes qualify.
        </p>
        <p>
          Closing a rift stops incoming raids. At home, warships and Planetary Defense repel attacks
          automatically. A breach costs at most 10% of local resources and military ships. Buildings are
          safe.
        </p>
        <p>
          For your first seven days, wormholes cannot raid your planets, even if you join an operation.
          Other players can still attack and conquer them.
        </p>
      </details>
      {failed && (
        <button className="control" onClick={reload}>
          Couldn’t refresh operations · Retry
        </button>
      )}
      {!state && !failed && <p>Locating wormholes…</p>}
      {state && (
        <>
          {focus && !events.some((w) => w.id === focus) && (
            <p>This operation has ended. Current openings are listed below.</p>
          )}
          <div className="tools">
            <div className="switches">
              {["All", "At risk", "Joined"].map((f) => (
                <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {f} ·{" "}
                  {events.filter((w) => f === "All" || (f === "At risk" ? danger(w) : w.joined)).length}
                </button>
              ))}
            </div>
            <select aria-label="Sort wormholes" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="distance">Nearest first</option>
              <option value="threat">Highest threat</option>
              <option value="progress">Most progress</option>
            </select>
          </div>
          {!visible.length && (
            <div className="well empty">
              <Orbit />
              {!events.length
                ? "The region is quiet. New rifts will appear near settled systems."
                : filter === "Joined"
                  ? "You have no fleets at a rift."
                  : "No colonies are at risk."}
            </div>
          )}
          {visible.map((w) => (
            <Operation
              key={w.id}
              w={w}
              shielded={!!shield}
              focus={focus === w.id}
              now={now}
              join={() => setJoining(w.id)}
              reload={reload}
            />
          ))}
          <Records profile={state.profile} />
        </>
      )}
      {mission && selectedPlanet && (
        <MissionDialog
          key={selectedPlanet.id}
          object={{
            ...mission,
            size: 1,
            type: "wormhole",
            wormhole: { threatLevel: mission.threatLevel, isClosed: false },
          }}
          mission="HOLD"
          distance={Math.hypot(mission.x - selectedPlanet.x, mission.y - selectedPlanet.y)}
          intel={"From " + selectedPlanet.name + " · Threat " + mission.threatLevel}
          onClose={() => setJoining(undefined)}
          onSent={() => {
            toast.success("Fleet dispatched to " + mission.name);
            setJoining(undefined);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Operation({
  w,
  now,
  shielded,
  focus,
  join,
  reload,
}: {
  w: Rift;
  now: number;
  shielded: boolean;
  focus: boolean;
  join: () => void;
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const me = w.commanders.find((c) => c.mine);
  const active = w.commanders.filter((c) => c.strength || c.inbound).length;
  async function withdraw() {
    setBusy(true);
    try {
      await api.post("/map/wormholes/" + w.id + "/withdraw");
      toast.success("Fleets recalled. Your contribution still counts.");
      setConfirm(false);
      reload();
    } catch {
      /* API displays the server error. */
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="well operation" data-threat={w.threatLevel} data-focus={focus}>
      <div className="rift-banner">
        <img className="rift-art" src="/assets/map/wormhole.svg" alt="" />
        <div>
          <b>
            {w.phase} · {w.threatLevel}/5
          </b>
          <h2>{w.name}</h2>
          <Link to={"/map?x=" + w.x + "&y=" + w.y}>
            <MapPin />[{w.x}, {w.y}] · {w.distance} ly
          </Link>
        </div>
        <div className="rift-prize">
          <strong>
            <FluxIcon />
            {fmt(w.pool)} Flux
          </strong>
          <small>Shared reward</small>
        </div>
      </div>
      {w.raids.map((raid) => (
        <RaidWarning key={raid.id} raid={raid} now={now} />
      ))}
      <div className="rift-body">
        <div className="rift-facts">
          <div>
            <small>{w.threatLevel === 5 ? "Fades in" : "Escalates in"}</small>
            <strong>{remaining(w.advancesAt, now)}</strong>
          </div>
          <div>
            <small>{w.threatLevel < 3 ? "First raid possible" : "Next raid window"}</small>
            <strong>{w.nextWaveAt ? remaining(w.nextWaveAt, now) : "—"}</strong>
          </div>
          <div>
            <small>Attack radius</small>
            <strong>{w.radius ? w.radius + " ly" : "None"}</strong>
          </div>
        </div>
        {!!w.colonies.length && (
          <small className={shielded ? "" : "warn"}>
            {shielded ? "Protected" : "In range"} · {w.colonies.join(", ")}
          </small>
        )}
        <div className="rift-progress">
          <strong>{Math.floor(w.progress * 100)}% sealed</strong>
          <span>
            {w.closesAt
              ? "Est. " + remaining(w.closesAt, now)
              : w.power
                ? "More strength needed"
                : w.joined
                  ? "Fleet inbound"
                  : "Awaiting fleets"}
          </span>
        </div>
        <progress aria-label="Closure progress" value={w.progress} max={1} />
        {me && (
          <small>
            Your contribution · {(100 * me.share).toFixed(1)}% of work ·{" "}
            {me.qualified
              ? "Bonus secured on closure"
              : me.strength
                ? "Building toward bonus"
                : me.inbound
                  ? "Inbound"
                  : "Withdrawn"}
          </small>
        )}
        <div className="rift-buttons">
          <details>
            <summary>
              <Users />
              {active} {active === 1 ? "commander" : "commanders"} · {fmt(w.power)} strength{" "}
              <ChevronDown />
            </summary>
            {!w.commanders.length && <small>Be the first to send warships.</small>}
            {w.commanders.map((c, i) => (
              <div className="commander" key={i}>
                <div>
                  {c.mine ? "You" : c.name}
                  <small>
                    {fmt(c.strength)} strength{c.inbound ? " · " + fmt(c.inbound) + " inbound" : ""}
                  </small>
                </div>
                <strong>{(c.share * 100).toFixed(1)}%</strong>
              </div>
            ))}
            {me && (
              <small>
                {me.qualified
                  ? "Qualified for the shared bonus"
                  : "Contribute 1% or send three fighters for ten minutes to qualify for the bonus."}
              </small>
            )}
          </details>
          <div>
            <button
              className="control"
              title="Copy operation link"
              aria-label="Copy operation link"
              onClick={async () => {
                const url = new URL("/wormholes", window.location.origin);
                url.searchParams.set("event", w.id);
                try {
                  await navigator.clipboard.writeText(url.href);
                  toast.success("Operation link copied. Share it with your allies.");
                } catch {
                  window.prompt("Share this operation with your allies", url.href);
                }
              }}
            >
              <Link2 />
            </button>
            <button className="control primary" onClick={join}>
              <Orbit />
              {w.joined ? "Reinforce" : "Join operation"}
            </button>
            {w.joined && (
              <button
                disabled={busy}
                className="control"
                onClick={() => (confirm ? withdraw() : setConfirm(true))}
              >
                {confirm ? "Confirm recall" : "Recall"}
              </button>
            )}
            {confirm && w.joined && (
              <button className="control" onClick={() => setConfirm(false)}>
                Cancel
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function Records({ profile: p }: { profile: Profile }) {
  const titles = [
    ["Rift Hunter", p.closures >= 1, "Close one rift"],
    ["Void Warden", p.closures >= 10, "Close ten rifts"],
    ["Guardian", p.highest === 5, "Close a level 5 rift"],
    ["Event Horizon", p.solo, "Solo a level 5 rift"],
    ["Protector", p.defenses >= 50, "Repel 50 raids"],
  ] as const;
  return (
    <details className="well rift-guide">
      <summary>
        <Trophy />
        Operation record · {fmt(p.closures)} closures <ChevronDown />
      </summary>
      <p>
        {fmt(p.flux)} Flux earned · {p.assists} joint closures · {p.defenses} raids repelled · Highest
        threat {p.highest}/5
      </p>
      {titles.map(([name, earned, goal]) => (
        <div key={name} className="commander">
          <strong>{name}</strong>
          <small>{earned ? "Earned" : goal}</small>
        </div>
      ))}
    </details>
  );
}
