import { isNight } from "@/lib/night";
import { useUniverseTime } from "@/components/game/NightDefense";
import { ModelImage } from "@/components/game/ModelImage";
import { confirmHostility } from "../Commander";
import { useGame } from "@/context/GameContext";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronUp, Rocket } from "lucide-react";
import { toast } from "sonner";
import { formatTime, formatNumber as fmt } from "@/lib/utils";
import { shipArt } from "@/lib/shipArt";
import { Filters, Modal, Pager, useSheet, message, type World, type Counts } from "./shared";
import api from "@/lib/api";
import { SiegePlanner } from "../SiegePlanner";
import {
  sum,
  type CombatMission,
  type Opposition,
  type Prediction,
  type Specs,
} from "../battlePlan";

type Origin = Pick<World, "id" | "name" | "x" | "y" | "combat" | "power" | "travel">;
type Wave = { planet: Origin; ships: Counts };
type Props = {
  target: {
    id: string;
    name: string;
    x: number;
    y: number;
    owner?: string;
    conquest?: { id?: string };
  };
  mission: CombatMission;
  config: Specs;
  draft?: Opposition;
  mapOrder?: boolean;
  label: string;
  onSent: () => void;
};
export function Planner(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="em-planner-link" onClick={() => setOpen(true)}>
        <Rocket size={16} /> Plan from multiple planets
      </button>
      {open && <Expedition {...props} close={() => setOpen(false)} />}
    </>
  );
}
function Expedition({
  target,
  mission,
  label,
  onSent,
  close,
  config,
  draft,
  mapOrder,
}: Props & { close: () => void }) {
  const { user, refreshUser } = useGame();
  const universeTime = useUniverseTime();
  const view = useSheet(target.id),
    d = view.data;
  const [chosen, setChosen] = useState<Record<string, Wave>>({}),
    [sync, slow] = useState(false),
    [busy, wait] = useState(false),
    [failure, error] = useState(""),
    [review, confirm] = useState(false);
  const [page, go] = useState(0);
  const [ratio, setRatio] = useState(75);
  const [sequence, setSequence] = useState<string[]>([]);
  const waves = review
    ? sequence.map((id) => chosen[id])
    : Object.values(chosen).filter((w) => Object.keys(w.ships).length);
  const offense = (w: Wave) =>
    Object.entries(w.ships).reduce((sum, [type, n]) => sum + n * d!.ships[type].offense, 0);
  const seconds = ({ planet: p, ships }: Wave) =>
    Math.ceil(
      Math.hypot(p.x - target.x, p.y - target.y) /
        Math.min(...Object.keys(ships).map((k) => d!.ships[k].speed)),
    );
  const last = Math.max(0, ...waves.map(seconds));
  const clock = (sec: number) => new Date(universeTime + sec * 1000).toLocaleTimeString();
  const count = waves.reduce((n, w) => n + Object.values(w.ships).reduce((a, b) => a + b, 0), 0);
  const selected: Counts = {};
  for (const w of waves)
    for (const [type, n] of Object.entries(w.ships)) selected[type] = (selected[type] || 0) + n;
  function move(from: number, to: number) {
    const next = sequence.slice();
    [next[from], next[to]] = [next[to], next[from]];
    setSequence(next);
    go(Math.floor(to / 20));
  }
  function choose(rows: Origin[], remove = false) {
    const next = { ...chosen };
    for (const p of rows) {
      if (remove) delete next[p.id];
      else
        next[p.id] = {
          planet: p,
          ships: Object.fromEntries(
            Object.entries(p.combat).map(([k, n]) => [
              k,
              Math.max(1, Math.floor((n * ratio) / 100)),
            ]),
          ),
        };
    }
    setChosen(next);
  }
  async function chooseAll() {
    wait(true);
    error("");
    try {
      const { data } = await api.get<Origin[]>("/empire", {
        params: { ...view.params, selection: "origins" },
      });
      choose(data);
    } catch (e) {
      error(message(e));
    } finally {
      wait(false);
    }
  }
  function edit(p: Origin, k: string, n: number) {
    const ships = { ...chosen[p.id].ships };
    if (n) ships[k] = Math.max(1, Math.min(chosen[p.id].planet.combat[k], Math.floor(n)));
    else delete ships[k];
    setChosen({ ...chosen, [p.id]: { planet: p, ships } });
  }
  async function send() {
    if (!confirmHostility(user?.graceUntil, mission, target.owner)) return;
    wait(true);
    error("");
    try {
      await api.post("/empire/launch", {
        mission,
        sync,
        targetId: target.id,
        owner: target.owner,
        expectedSiege: target.conquest?.id ?? null,
        waves: waves.map((w) => ({
          originId: w.planet.id, ships: w.ships,
          expectedNight: mission === "ATTACK" && target.owner !== "SYSTEM"
            ? isNight(universeTime + (sync ? last : seconds(w)) * 1000) : undefined,
        })),
      });
      void refreshUser();
      toast.success(waves.length + " fleets dispatched");
      close();
      onSent();
    } catch (e) {
      error(message(e));
      confirm(false);
      view.reload();
    } finally {
      wait(false);
    }
  }
  const origins = (prediction?: Prediction) =>
    d && (
      <div className="em-origins" key={review ? "review" + page : "list" + d.page}>
        {(review ? waves.slice(page * 20, page * 20 + 20).map((w) => w.planet) : d.rows).map(
          (p, index) => {
            const w = chosen[p.id];
            const duration = review && sync ? last : w ? seconds(w) : p.travel;
            const position = page * 20 + index;
            const result = prediction?.waves?.[position];
            return (
              <div key={p.id}>
                <label>
                  {!review && (
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={!!w}
                      onChange={() => choose([p], !!w)}
                    />
                  )}
                  <span className="grow">
                    {review && <b>#{position + 1} </b>}
                    {p.name}
                    <small>
                      [{p.x}, {p.y}] ·{" "}
                      {w
                        ? fmt(offense(w)) + " offense selected"
                        : fmt(p.power) + " offense at home"}
                    </small>
                  </span>
                  <span>
                    {formatTime(duration)}
                    <small>~{clock(duration)}</small>
                  </span>
                </label>
                {w && (
                  <div className="em-tools">
                    {Object.entries(w.planet.combat).map(([k, max]) =>
                      review && !w.ships[k] ? null : (
                        <label key={k}>
                          <ModelImage src={shipArt(k)} alt={d.ships[k].name} width="34" />
                          {review ? (
                            fmt(w.ships[k])
                          ) : (
                            <>
                              <input
                                type="number"
                                disabled={busy}
                                aria-label={p.name + " " + d.ships[k].name}
                                min={0}
                                max={max}
                                value={w.ships[k] || ""}
                                onChange={(e) => edit(w.planet, k, +e.target.value)}
                              />
                              / {fmt(max)}
                            </>
                          )}
                        </label>
                      ),
                    )}
                    {review && sync && waves.length > 1 && (
                      <div className="bp-actions ml-auto">
                        <button
                          className="control"
                          disabled={busy || position === 0}
                          aria-label={"Move " + p.name + " earlier"}
                          onClick={() => move(position, position - 1)}
                        >
                          <ChevronUp />
                        </button>
                        <button
                          className="control"
                          disabled={busy || position === waves.length - 1}
                          aria-label={"Move " + p.name + " later"}
                          onClick={() => move(position, position + 1)}
                        >
                          <ChevronDown />
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {result?.skipped && <small>Siege already resolved · Returns home</small>}
                {result &&
                  !result.skipped &&
                  (mission === "ATTACK" || (mission === "SUPPORT" && target.conquest?.id)) && (
                    <small>
                      {!mapOrder && result.nightDefense && "Night defense +100% · "}
                      {result.draw ? "Draw" : result.attackerWon ? "Victory" : "Defeat"} ·{" "}
                      {fmt(sum(w.ships) - sum(result.attackerRemaining))} lost ·{" "}
                      {fmt(sum(result.defenderRemaining))} defenders left
                    </small>
                  )}
              </div>
            );
          },
        )}
      </div>
    );
  return (
    <Modal title={label + " · " + target.name} close={close} busy={busy}>
      {!review && (
        <>
          <Filters view={view}>
            <select
              value={view.sort}
              aria-label="Sort origins"
              onChange={(e) => view.change(e.target.value)}
            >
              <option value="travel">Shortest travel</option>
              <option value="power">Highest offense</option>
              <option value="name">Name</option>
            </select>
          </Filters>
          <div className="em-tools em-choose">
            <select
              value={ratio}
              aria-label="Warships to select"
              onChange={(e) => setRatio(+e.target.value)}
            >
              {[25, 50, 75, 100].map((n) => (
                <option key={n} value={n}>
                  {n}%
                </option>
              ))}
            </select>
            <button
              className="control"
              disabled={!d?.total || view.busy || busy}
              onClick={() => choose(d!.rows)}
            >
              Page
            </button>
            {d && d.total > d.size && (
              <button className="control" disabled={busy || view.busy} onClick={chooseAll}>
                All {fmt(d.total)}
              </button>
            )}
            <button className="control" disabled={busy} onClick={() => setChosen({})}>
              Clear
            </button>
          </div>
          <small>
            Select origins to edit counts. Each percentage takes at least one of each ready warship
            type.
          </small>
        </>
      )}
      {view.error && <p role="alert">{view.error}</p>}
      {review ? (
        <>
          <small>
            {sync
              ? "Shared arrival · Use the arrows to set wave order. All fleets fly at the slowest speed both ways."
              : "Ordered by flight time. Tied arrivals may resolve in a different order."}{" "}
            Each fleet fights separately and returns home.
          </small>
          <SiegePlanner
            target={target.id}
            mapOrder={mapOrder}
            mission={mission}
            active={!!target.conquest?.id}
            neutral={target.owner === "SYSTEM"}
            own={target.owner === user?.id}
            draft={draft}
            flight={sync ? last : seconds(waves[0])}
            selected={selected}
            waves={waves.map((w) => w.ships)}
            waveSeconds={waves.map((w) => sync ? last : seconds(w))}
            config={config}
          >
            {origins}
          </SiegePlanner>
        </>
      ) : (
        origins()
      )}
      {!review && <Pager view={view} />}
      {review && waves.length > 20 && (
        <div className="em-pager">
          <button className="control" disabled={!page} onClick={() => go(page - 1)}>
            Previous
          </button>
          <span>
            {page + 1} / {Math.ceil(waves.length / 20)}
          </span>
          <button
            className="control"
            disabled={(page + 1) * 20 >= waves.length}
            onClick={() => go(page + 1)}
          >
            Next
          </button>
        </div>
      )}
      {!review &&
        (d?.tech.includes("LOGISTICS") ? (
          <label>
            <input
              type="checkbox"
              checked={sync}
              disabled={review}
              onChange={(e) => slow(e.target.checked)}
            />{" "}
            Match the slowest flight for a shared arrival
          </label>
        ) : (
          <Link to="/techtree" className="text-primary">
            Research Advanced Logistics for synchronized arrivals →
          </Link>
        ))}
      <p>
        {waves.length} {waves.length === 1 ? "fleet" : "fleets"} · {fmt(count)} ships ·{" "}
        {fmt(waves.reduce((sum, w) => sum + offense(w), 0))} offense
        {count > 0 && " · " + (sync ? "Together" : "Last arrival") + " in " + formatTime(last)}
      </p>
      {waves.length !== Object.keys(chosen).length && (
        <small>Choose ships or uncheck empty origins.</small>
      )}
      {failure && <p role="alert">{failure}</p>}
      <div className="em-tools">
        {review && (
          <button className="control" onClick={() => confirm(false)} disabled={busy}>
            Edit
          </button>
        )}
        <button
          className="control primary grow"
          disabled={!count || busy || waves.length !== Object.keys(chosen).length}
          onClick={() => {
            if (review) void send();
            else {
              go(0);
              const ordered = sync ? waves : waves.slice().sort((a, b) => seconds(a) - seconds(b));
              setSequence(ordered.map((w) => w.planet.id));
              confirm(true);
            }
          }}
        >
          {review
            ? "Dispatch " + waves.length + (waves.length === 1 ? " fleet" : " fleets")
            : "Review orders"}
        </button>
      </div>
    </Modal>
  );
}
