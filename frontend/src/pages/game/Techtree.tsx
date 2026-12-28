import WikiLink from "@/wiki/WikiLink";
import { Link, useLocation } from "react-router-dom";
import { useLayoutEffect, useState, useEffect, useRef } from "react";
import api from "@/lib/api";
import { useGame } from "@/context/GameContext";
import { formatTime, formatNumber } from "@/lib/utils";
import { Lock, CheckCircle2, X, Clock, ChevronRight } from "lucide-react";
import { FluxIcon } from "@/components/ui/icons";
import { toast } from "sonner";
import { CLASSES } from "./PlayerSetup";

type TechtreeNode = {
  name: string;
  description: string;
  benefits: string;
  costFlux: number;
  buildTimeInSeconds: number;
  requirements: string[];
  classes: string[];
  icon: string;
};

type QueueItem = {
  id: string;
  nodeId: string;
  status: string;
  durationSec: number;
  startedAt: string;
  finishedAt: string;
};

export default function Techtree() {
  const { user, refreshUser } = useGame();
  const [nodes, setNodes] = useState<Record<string, TechtreeNode>>({});
  const [researched, setResearched] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [playerClass, setPlayerClass] = useState<string>("");
  const location = useLocation();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    location.state?.reviewNodeId ?? null,
  );

  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    if (selectedNodeId && nodes[selectedNodeId]) dialog.current?.showModal();
    else dialog.current?.close();
  }, [selectedNodeId, nodes]);

  const [now, setNow] = useState(Date.now());
  const lastFetchTriggerRef = useRef<number>(0);

  const fetchTechtree = async () => {
    try {
      const { data } = await api.get("/techtree");
      setNodes(data.nodes);
      setResearched(data.researched);
      setQueue(data.queue);
      setPlayerClass(data.playerClass);
    } catch (err) {
      console.error("Failed to fetch techtree", err);
      toast.error("Couldn’t load research.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTechtree();
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (queue.length > 0 && queue[0].startedAt) {
      const q = queue[0];
      const start = new Date(q.startedAt).getTime();
      const elapsedSec = Math.floor((now - start) / 1000);

      if (elapsedSec === q.durationSec || (elapsedSec > q.durationSec && elapsedSec % 5 === 0)) {
        if (lastFetchTriggerRef.current !== elapsedSec) {
          lastFetchTriggerRef.current = elapsedSec;
          fetchTechtree();
          refreshUser();
        }
      }
    }
  }, [now, queue, refreshUser]);

  const handleResearch = async (nodeId: string) => {
    if (pending) return;
    setPending(true);
    try {
      await api.post("/techtree/research", { nodeId });
      setSelectedNodeId(null);
      await fetchTechtree();
      await refreshUser();
    } catch (err: any) {
      setFailure(err.response?.data?.error || "Couldn’t start research.");
    } finally {
      setPending(false);
    }
  };

  const getFinishTimeString = (finishTimeMs: number) => {
    const finishDate = new Date(finishTimeMs);
    const nowObj = new Date();
    const isSameDay =
      finishDate.getDate() === nowObj.getDate() &&
      finishDate.getMonth() === nowObj.getMonth() &&
      finishDate.getFullYear() === nowObj.getFullYear();
    const timeStr = finishDate.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    if (!isSameDay) {
      const dateStr = finishDate.toLocaleDateString([], { month: "short", day: "numeric" });
      return `${dateStr} ${timeStr}`;
    }
    return timeStr;
  };

  const renderActiveResearch = () => {
    if (queue.length === 0) return null;
    const q = queue[0];
    const nodeConfig = nodes[q.nodeId];
    if (!nodeConfig) return null;

    const start = new Date(q.startedAt).getTime();
    const finishTimeMs = start + q.durationSec * 1000;
    const elapsedSec = Math.floor((now - start) / 1000);
    const progress = Math.min(100, Math.max(0, (elapsedSec / q.durationSec) * 100));
    const remSec = Math.max(0, q.durationSec - elapsedSec);

    return (
      <section className="well experiment">
        <img src="/buildings/research_lab.webp" alt="" />
        <div>
          <h2>{nodeConfig.name}</h2>
          <small>Finishes {getFinishTimeString(finishTimeMs)}</small>
        </div>
        <strong>{formatTime(remSec)}</strong>
        <progress aria-label="Research progress" max="100" value={progress} />
      </section>
    );
  };

  // Group nodes into tiers for dependency arrows
  const tiers: string[][] = [];
  const placed = new Set<string>();

  if (Object.keys(nodes).length > 0) {
    let keepGoing = true;
    while (keepGoing) {
      const currentTier: string[] = [];
      Object.entries(nodes).forEach(([id, node]) => {
        if (!placed.has(id)) {
          const reqsMet = node.requirements.every((req) => placed.has(req));
          if (reqsMet) {
            currentTier.push(id);
          }
        }
      });
      if (currentTier.length > 0) {
        tiers.push(currentTier);
        currentTier.forEach((id) => placed.add(id));
      } else {
        keepGoing = false;
        // Dump the rest (unreachable/cycles)
        const remainder = Object.keys(nodes).filter((id) => !placed.has(id));
        if (remainder.length > 0) {
          tiers.push(remainder);
        }
      }
    }
  }

  function status(id: string) {
    const node = nodes[id];
    if (researched.includes(id)) return "Complete";
    if (queue.some((q) => q.nodeId === id)) return "Researching";
    if (node.classes?.length && !node.classes.includes(playerClass))
      return node.classes.join(" / ") + " only";
    if (!node.requirements.every((req) => researched.includes(req))) return "Locked";
    if (queue.length) return "Lab busy";
    if (!user || user.flux < node.costFlux) return "Need Flux";
    return "Available";
  }
  function inspect(id: string) {
    setFailure("");
    setSelectedNodeId(id);
  }
  const selected = selectedNodeId && nodes[selectedNodeId];
  const art: Record<string, string> = {
    PLANNING: "buildings/government_building",
    AUTO_BUILD: "buildings/storage",
    AUTO_SHIPS: "buildings/shipyard",
    REGIONAL: "buildings/trading_hub",
    AUTO_FREIGHT: "buildings/trading_hub",
    LOGISTICS: "ships/battleship",
    EXCAVATION: "ships/miner",
    COMPRESSION: "buildings/storage",
    ANALYSIS: "buildings/isotope_collector",
    DEEP_MINING: "ships/miner",
    PRODUCTION_1: "buildings/titanium_mine",
    PRODUCTION_2: "buildings/isotope_collector",
    HARVESTER_PROD: "ships/miner",
    BASTION_SHIELD_1: "ships/bulwark",
    COMMANDER_ATTACK_1: "ships/battleship",
  };
  const image = (id: string) => "/" + (art[id] ?? "buildings/research_lab") + ".webp";
  return (
    <div className="command science">
      <header className="page-title">
        <h1>
          Research
          <WikiLink topic="research" />
        </h1>
        <span>
          {researched.length} / {Object.keys(nodes).length} complete
        </span>
      </header>
      <details className="well specialties">
        <summary>
          <img src="/buildings/research_lab.webp" alt="" />
          <div>
            <strong>{playerClass}</strong>
            <small>{CLASSES.find((c) => c.id === playerClass)?.benefits.join(" · ")}</small>
          </div>
          <span>
            Class bonuses <ChevronRight />
          </span>
        </summary>
        <div>
          {CLASSES.map((c) => (
            <div key={c.id}>
              <strong>
                <c.icon />
                {c.name}
              </strong>
              {c.benefits.map((b) => (
                <small key={b}>{b}</small>
              ))}
            </div>
          ))}
        </div>
      </details>
      {renderActiveResearch()}
      {loading ? (
        <p>Loading research…</p>
      ) : !tiers.length ? (
        <button className="control" onClick={fetchTechtree}>
          Reload research
        </button>
      ) : (
        <div className="tech-tree">
          <Dependencies nodes={nodes} researched={researched} />
          {tiers.map((ids, i) => (
            <section key={i}>
              <h2>Tier {i + 1}</h2>
              <div>
                {ids.map((id) => {
                  const node = nodes[id],
                    state = status(id);
                  const locked = state === "Locked" || state.endsWith("only");
                  return (
                    <button
                      id={"node-" + id}
                      key={id}
                      className="well technology"
                      data-locked={locked}
                      data-state={state}
                      onClick={() => inspect(id)}
                    >
                      <img src={image(id)} alt="" />
                      <span>
                        <strong>{node.name}</strong>
                        <small>
                          {locked ? <Lock /> : state === "Complete" ? <CheckCircle2 /> : null}
                          {state}
                        </small>
                        <span className="cost">
                          <FluxIcon /> {formatNumber(node.costFlux)} <Clock />{" "}
                          {formatTime(node.buildTimeInSeconds)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      <dialog
        ref={dialog}
        className="tech-info"
        aria-label="Technology details"
        onCancel={() => setSelectedNodeId(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelectedNodeId(null);
        }}
      >
        {selected && selectedNodeId && (
          <article>
            <header>
              <img src={image(selectedNodeId)} alt="" />
              <div>
                <h2>{selected.name}</h2>
                <small>{status(selectedNodeId)}</small>
              </div>
              <button aria-label="Close technology details" onClick={() => setSelectedNodeId(null)}>
                <X />
              </button>
            </header>
            <p>{selected.description}</p>
            <strong>{selected.benefits}</strong>
            {!!selected.requirements.length && (
              <div>
                <small>Requires</small>
                {selected.requirements.map((req) => (
                  <button key={req} disabled={!nodes[req]} onClick={() => inspect(req)}>
                    {researched.includes(req) ? <CheckCircle2 /> : <Lock />}
                    {nodes[req]?.name ?? req}
                    <ChevronRight />
                  </button>
                ))}
              </div>
            )}
            {Object.keys(nodes).some((key) => nodes[key].requirements.includes(selectedNodeId)) && (
              <div>
                <small>Unlocks</small>
                {Object.keys(nodes)
                  .filter((key) => nodes[key].requirements.includes(selectedNodeId))
                  .map((key) => (
                    <button key={key} onClick={() => inspect(key)}>
                      {nodes[key].name}
                      <ChevronRight />
                    </button>
                  ))}
              </div>
            )}
            <span className="cost">
              <FluxIcon />
              {formatNumber(selected.costFlux)} Flux <Clock />
              {formatTime(selected.buildTimeInSeconds)}
            </span>
            {failure && <p role="alert">{failure}</p>}
            {status(selectedNodeId) === "Need Flux" && user ? (
              <>
                <p>
                  {formatNumber(user.flux)} Flux available ·{" "}
                  {formatNumber(selected.costFlux - user.flux)} more needed
                </p>
                <Link
                  className="control primary"
                  to="/trading"
                  state={{
                    research: { id: selectedNodeId, name: selected.name, cost: selected.costFlux },
                  }}
                >
                  Exchange resources
                </Link>
              </>
            ) : (
              <button
                className="control primary"
                disabled={pending || status(selectedNodeId) !== "Available"}
                onClick={() => handleResearch(selectedNodeId)}
              >
                {pending
                  ? "Starting…"
                  : status(selectedNodeId) === "Available"
                    ? "Start research"
                    : status(selectedNodeId)}
              </button>
            )}
          </article>
        )}
      </dialog>
    </div>
  );
}

// Measure the actual buttons so wrapped names and font scaling keep the links aligned.
function Dependencies({
  nodes,
  researched,
}: {
  nodes: Record<string, TechtreeNode>;
  researched: string[];
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [lines, setLines] = useState<{ path: string; from: string; to: string }[]>([]);
  useLayoutEffect(() => {
    const root = svg.current!.parentElement!;
    const observer = new ResizeObserver(() => {
      const origin = root.getBoundingClientRect();
      const links = [];
      for (const [to, node] of Object.entries(nodes)) {
        const end = document.getElementById("node-" + to)?.getBoundingClientRect();
        if (!end) continue;
        for (const from of node.requirements) {
          const start = document.getElementById("node-" + from)?.getBoundingClientRect();
          if (!start || start.right >= end.left) continue;
          const x = start.right - origin.left,
            y = start.top - origin.top + start.height / 2;
          const u = end.left - origin.left,
            v = end.top - origin.top + end.height / 2;
          const mid = (x + u) / 2;
          links.push({ from, to, path: `M${x},${y} H${mid} V${v} H${u}` });
        }
      }
      setLines(links);
    });
    observer.observe(root);
    root.querySelectorAll("button").forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [nodes]);
  return (
    <svg ref={svg} aria-hidden="true" className="dependencies">
      {lines.map(({ path, from, to }) => (
        <path d={path} key={from + to} data-ready={researched.includes(from)} />
      ))}
    </svg>
  );
}
