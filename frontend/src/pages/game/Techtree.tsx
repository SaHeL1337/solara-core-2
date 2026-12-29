import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  FlaskConical,
  Lock,
  Target,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { FluxIcon } from "@/components/ui/icons";
import { useGame } from "@/context/GameContext";
import api from "@/lib/api";
import { formatNumber, formatTime } from "@/lib/utils";
import WikiLink from "@/wiki/WikiLink";
import { CLASSES } from "./PlayerSetup";
import { useQueueFinish } from "./useQueueFinish";
import {
  benefit,
  elapsedTime,
  illustration,
  layout,
  plan,
  projectEffect,
  remaining,
  routeTo,
  type ResearchState,
} from "./research";
import "./research.css";

const empty: ResearchState = {
  nodes: {},
  researched: [],
  playerClass: "",
  queue: [],
  researchGoalId: null,
};

export default function Techtree() {
  const { user, refreshUser } = useGame();
  const [state, setState] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [now, setNow] = useState(Date.now);
  const location = useLocation();
  const [selected, setSelected] = useState<string | null>(location.state?.reviewNodeId ?? null);
  const [hover, setHover] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const { nodes, researched, queue, playerClass, researchGoalId: goal } = state;
  const active = queue[0];
  const flux = user?.flux ?? 0;
  const tree = useMemo(() => layout(nodes, playerClass), [nodes, playerClass]);
  const complete = tree.visible.filter((id) => researched.includes(id)).length;
  const id = selected && tree.positions.has(selected) ? selected : null;
  const target = id ?? hover ?? goal;
  const path = useMemo(() => (target ? routeTo(nodes, target) : []), [target, nodes]);
  const goalPath = useMemo(() => (goal ? routeTo(nodes, goal) : []), [goal, nodes]);
  const goalPlan = plan(state, goalPath, now);
  const activeClass = CLASSES.find((c) => c.id === playerClass);
  const [mobile, setMobile] = useState(() => matchMedia("(max-width:820px)").matches);

  const reload = useCallback(async () => {
    try {
      const { data } = await api.get<ResearchState>("/techtree");
      setState(data);
      setNow(Date.now());
    } catch {
      toast.error("Couldn’t load research.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  useQueueFinish(reload, active?.finishedAt);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  useEffect(() => {
    const query = matchMedia("(max-width:820px)");
    const change = () => {
      setMobile(query.matches);
      setHover(null);
    };
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (id) {
      if (!el.open) el.showModal();
      el.scrollTop = 0;
    } else el.close();
  }, [id]);

  function inspect(value: string | null) {
    setFailure("");
    setHover(null);
    setSelected(value);
  }
  async function act(action: "research" | "goal", nodeId: string | null) {
    if (pending) return;
    setPending(true);
    try {
      const { data } = await api.post("/techtree/" + action, { nodeId });
      if (action === "goal") {
        setState((previous) => ({ ...previous, researchGoalId: data.researchGoalId }));
      } else {
        await Promise.all([reload(), refreshUser()]);
      }
      inspect(null);
    } catch (error: any) {
      setFailure(error.response?.data?.error || "Couldn’t save research.");
    } finally {
      setPending(false);
    }
  }

  function status(key: string) {
    if (researched.includes(key)) return "Complete";
    if (active?.nodeId === key) return "Researching";
    if (!nodes[key].requirements.every((req) => researched.includes(req))) return "Locked";
    if (active) return "Lab busy";
    return flux < nodes[key].costFlux ? "Need Flux" : "Available";
  }

  function card(key: string) {
    const node = nodes[key],
      label = status(key),
      position = tree.positions.get(key)!;
    const working = label === "Researching";
    const Icon = working
      ? FlaskConical
      : label === "Complete"
        ? CircleCheck
        : label === "Locked"
          ? Lock
          : null;
    return (
      <button
        key={key}
        id={"node-" + key}
        className="technology"
        data-state={label}
        data-onpath={path.includes(key)}
        data-goal={key === goal}
        style={mobile ? undefined : { gridColumn: position.tier, gridRow: position.row + 1 }}
        onMouseEnter={() => !mobile && setHover(key)}
        onMouseLeave={() => setHover(null)}
        onFocus={(e) => {
          if (!mobile && e.currentTarget.matches(":focus-visible")) setHover(key);
        }}
        onBlur={() => setHover(null)}
        onClick={() => inspect(key)}
      >
        <img src={illustration(key)} alt="" />
        <span className="tech-copy">
          <strong>{node.name}</strong>
          <small>{benefit(key, node)}</small>
        </span>
        <span className="tech-facts">
          <span>
            {Icon && <Icon />}
            {working ? formatTime(remaining(active, now)) : label}
          </span>
          {key === goal && <Target aria-label="Research goal" />}
          {!working && label !== "Complete" && (
            <>
              <span>
                <FluxIcon />
                {formatNumber(node.costFlux)}
              </span>
              <span>
                <Clock />
                {elapsedTime(node.buildTimeInSeconds)}
              </span>
            </>
          )}
        </span>
        {working && (
          <progress
            aria-label="Research progress"
            max={active.durationSec}
            value={active.durationSec - remaining(active, now)}
          />
        )}
      </button>
    );
  }

  function details(key: string) {
    const node = nodes[key];
    const label = status(key);
    const proposed = plan(state, path, now);
    const unlocks = tree.visible.filter((other) => nodes[other].requirements.includes(key));
    const unmet = label === "Locked";
    const done = label === "Complete";
    return (
      <article>
        <header>
          <img src={illustration(key)} alt="" />
          <div>
            <small>
              Tier {tree.positions.get(key)?.tier} · {label}
            </small>
            <h2>{node.name}</h2>
            <span className="cost">
              <FluxIcon />
              {formatNumber(node.costFlux)} Flux <Clock />
              {elapsedTime(node.buildTimeInSeconds)}
            </span>
          </div>
          <button aria-label="Close technology details" onClick={() => inspect(null)}>
            <X />
          </button>
        </header>
        <p>{projectEffect(node.benefits)}</p>
        {key === "PRODUCTION_1" && (
          <Link className="tech-building" to="/wiki/shield-generator">
            Unlocks the Shield Generator <ChevronRight />
          </Link>
        )}
        {path.length > 1 && (
          <section>
            <h3>{unmet ? "Research path" : "Prerequisites"}</h3>
            {path
              .filter((step) => unmet || step !== key)
              .map((step) => {
                const isDone = researched.includes(step),
                  working = active?.nodeId === step;
                return (
                  <button
                    key={step}
                    disabled={step === key}
                    className="tech-step"
                    onClick={() => inspect(step)}
                  >
                    {isDone ? (
                      <Check />
                    ) : working ? (
                      <FlaskConical />
                    ) : step === key ? (
                      <Target />
                    ) : step === proposed.next ? (
                      <ArrowRight />
                    ) : (
                      <Lock />
                    )}
                    {nodes[step].name}
                    <small>
                      {isDone
                        ? "Done"
                        : working
                          ? formatTime(remaining(active, now))
                          : formatNumber(nodes[step].costFlux) + " Flux"}
                    </small>
                  </button>
                );
              })}
            {unmet && (
              <div className="tech-total">
                <span>Remaining</span>
                <strong>{formatNumber(proposed.cost)} Flux</strong>
                <span>{elapsedTime(proposed.seconds)}</span>
              </div>
            )}
          </section>
        )}
        {!!unlocks.length && (
          <section>
            <h3>Unlocks</h3>
            {unlocks.map((step) => (
              <button className="tech-step" key={step} onClick={() => inspect(step)}>
                {nodes[step].name}
                <ChevronRight />
              </button>
            ))}
          </section>
        )}
        {failure && <p role="alert">{failure}</p>}
        {label === "Need Flux" && (
          <p>
            {formatNumber(flux)} Flux available · {formatNumber(node.costFlux - flux)} more needed
          </p>
        )}
        {!done && (
          <footer>
            {label === "Available" && (
              <button
                className="control primary"
                disabled={pending}
                onClick={() => act("research", key)}
              >
                Start research
              </button>
            )}
            {label === "Need Flux" && (
              <Link
                className="control primary"
                to="/trading"
                state={{ research: { id: key, name: node.name, cost: node.costFlux } }}
              >
                Exchange resources
              </Link>
            )}
            {unmet && proposed.next && (
              <button className="control" onClick={() => inspect(proposed.next!)}>
                Next · {nodes[proposed.next].name} <ChevronRight />
              </button>
            )}
            <button
              className={"control" + (unmet ? " primary" : "")}
              disabled={pending}
              onClick={() => act("goal", goal === key ? null : key)}
            >
              <Target />
              {goal === key ? "Clear goal" : goal ? "Change research goal" : "Set research goal"}
            </button>
          </footer>
        )}
      </article>
    );
  }

  return (
    <div className="command science">
      <header className="page-title">
        <h1 className="flex items-center gap-2">
          Research <WikiLink topic="research" />
        </h1>
        <nav>
          <span>
            {complete} / {tree.visible.length} complete
          </span>
          <Link to="/trading">
            <FluxIcon />
            {formatNumber(flux)} Flux
          </Link>
        </nav>
      </header>
      {loading ? (
        <p>Loading research…</p>
      ) : !tree.visible.length ? (
        <button className="control" onClick={reload}>
          Reload research
        </button>
      ) : (
        <>
          <div className="lab-status well">
            {activeClass && (
              <details className="lab-class">
                <summary>
                  <activeClass.icon />
                  {activeClass.name}
                  <ChevronDown />
                </summary>
                <div>
                  {CLASSES.map((c) => (
                    <section key={c.id}>
                      <strong>
                        <c.icon />
                        {c.name}
                      </strong>
                      {c.benefits.map((b) => (
                        <small key={b}>{b}</small>
                      ))}
                    </section>
                  ))}
                </div>
              </details>
            )}
            {active && nodes[active.nodeId] ? (
              <button className="lab-active" onClick={() => inspect(active.nodeId)}>
                <FlaskConical />
                {nodes[active.nodeId].name}
                <progress
                  aria-label="Lab progress"
                  max={active.durationSec}
                  value={active.durationSec - remaining(active, now)}
                />
                <strong>{formatTime(remaining(active, now))}</strong>
              </button>
            ) : (
              <span className="lab-idle">
                <FlaskConical />
                {complete === tree.visible.length ? "All research complete" : "Lab idle"}
              </span>
            )}
            {!goal && complete !== tree.visible.length && (
              <small className="lab-tip">
                <Target />
                Select a technology to set a goal
              </small>
            )}
            {goal && nodes[goal] && (
              <div className="lab-goal">
                <button onClick={() => inspect(goal)}>
                  <Target />
                  <strong>{nodes[goal].name}</strong>
                </button>
                <small>
                  {formatNumber(goalPlan.cost)} Flux · {elapsedTime(goalPlan.seconds)} remaining
                </small>
                {goalPlan.next && (
                  <button className="goal-next" onClick={() => inspect(goalPlan.next!)}>
                    Next · {nodes[goalPlan.next].name}
                    <ChevronRight />
                  </button>
                )}
                <button
                  aria-label="Clear goal"
                  title="Clear goal"
                  disabled={pending}
                  onClick={() => act("goal", null)}
                >
                  <X />
                </button>
              </div>
            )}
          </div>
          {mobile ? (
            <div className="mobile-research">
              {Array.from(tree.groups, ([branch, keys]) => (
                <details
                  key={branch}
                  className="well"
                  open={
                    keys.includes(goalPlan.next ?? "") ||
                    keys.includes(active?.nodeId) ||
                    (!goal && !active && branch === "Economy")
                  }
                >
                  <summary>
                    {branch}
                    <small>
                      {keys.filter((key) => researched.includes(key)).length} / {keys.length}
                    </small>
                    <ChevronDown />
                  </summary>
                  <div>
                    {keys.map((key, index) => {
                      const requirements = nodes[key].requirements;
                      const links =
                        requirements.length === 1 && requirements[0] === keys[index - 1]
                          ? []
                          : requirements;
                      return (
                        <div key={key} className="mobile-step">
                          {!!links.length && (
                            <small>
                              Requires{" "}
                              {links.map((req, i) => (
                                <span key={req}>
                                  {i > 0 ? " + " : ""}
                                  <button onClick={() => inspect(req)}>{nodes[req]?.name}</button>
                                </span>
                              ))}
                            </small>
                          )}
                          {card(key)}
                        </div>
                      );
                    })}
                  </div>
                </details>
              ))}
            </div>
          ) : (
            <Board tree={tree} state={state} path={path} card={card} />
          )}
        </>
      )}
      <dialog
        ref={dialog}
        className="research-dialog"
        aria-label="Technology details"
        onCancel={() => inspect(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) inspect(null);
        }}
      >
        {id && details(id)}
      </dialog>
    </div>
  );
}

type BoardProps = {
  tree: ReturnType<typeof layout>;
  state: ResearchState;
  path: string[];
  card: (id: string) => React.ReactNode;
};

function Board({ tree, state, path, card }: BoardProps) {
  const root = useRef<HTMLDivElement>(null);
  const port = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<{ from: string; to: string; d: string }[]>([]);
  const [edges, setEdges] = useState({ left: false, right: false });
  const drag = useRef<{ x: number; offset: number } | null>(null);
  function checkEdges() {
    const el = port.current!;
    setEdges({
      left: el.scrollLeft > 1,
      right: el.scrollWidth - el.scrollLeft > el.clientWidth + 1,
    });
  }
  useLayoutEffect(() => {
    const el = root.current!;
    const observer = new ResizeObserver(() => {
      checkEdges();
      const bounds = el.getBoundingClientRect();
      const box = (key: string) => document.getElementById("node-" + key)?.getBoundingClientRect();
      const connections = [];
      for (const to of tree.visible) {
        const b = box(to);
        if (!b) continue;
        for (const from of state.nodes[to].requirements) {
          const a = box(from);
          if (!a) continue;
          const x = a.right - bounds.left,
            y = a.top + a.height / 2 - bounds.top;
          const u = b.left - bounds.left,
            v = b.top + b.height / 2 - bounds.top;
          const mid = (x + u) / 2;
          const r = Math.min(6, Math.abs(y - v) / 2),
            turn = r * Math.sign(v - y);
          const bend = r
            ? `H${mid - r} q${r} 0 ${r} ${turn} V${v - turn} q0 ${turn} ${r} ${turn}`
            : "";
          connections.push({ from, to, d: `M${x} ${y} ${bend} H${u - 2} m-4 -4 l4 4 -4 4` });
        }
      }
      setLines(connections);
    });
    observer.observe(el);
    observer.observe(port.current!);
    el.querySelectorAll("button").forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [tree, state.nodes]);
  return (
    <section className="research-board" aria-label="Technology tree">
      {(edges.left || edges.right) && (
        <div className="tree-pan">
          <button
            aria-label="Earlier tiers"
            disabled={!edges.left}
            onClick={() => port.current?.scrollBy({ left: -260 })}
          >
            <ChevronLeft />
          </button>
          <button
            aria-label="Later tiers"
            disabled={!edges.right}
            onClick={() => port.current?.scrollBy({ left: 260 })}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      <div
        ref={port}
        className="tree-viewport"
        onScroll={checkEdges}
        onPointerDown={(e) => {
          if (
            e.pointerType !== "mouse" ||
            e.button !== 0 ||
            (e.target instanceof Element && e.target.closest("button"))
          )
            return;
          drag.current = { x: e.clientX, offset: e.currentTarget.scrollLeft };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current)
            e.currentTarget.scrollLeft = drag.current.offset + drag.current.x - e.clientX;
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <div
          className="tech-tree"
          ref={root}
          data-highlight={path.length > 0}
          style={{ gridTemplateColumns: "repeat(" + tree.tiers + ",minmax(190px,1fr))" }}
        >
          {Array.from({ length: tree.tiers }, (_, i) => (
            <h2 key={i}>Tier {i + 1}</h2>
          ))}
          <svg className="tree-links" aria-hidden="true">
            {[...lines]
              .sort((a, b) => Number(path.includes(a.to)) - Number(path.includes(b.to)))
              .map(({ from, to, d }) => (
                <path
                  key={from + "-" + to}
                  d={d}
                  data-onpath={path.includes(from) && path.includes(to)}
                  data-ready={state.researched.includes(from)}
                />
              ))}
          </svg>
          {tree.visible.map(card)}
        </div>
      </div>
    </section>
  );
}
