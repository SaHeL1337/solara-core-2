export interface Technology {
  name: string;
  description: string;
  benefits: string;
  costFlux: number;
  buildTimeInSeconds: number;
  requirements: string[];
  classes: string[];
  productionPercent?: number;
}
export type Catalog = Record<string, Technology>;
export interface Project {
  nodeId: string;
  durationSec: number;
  finishedAt: string;
}
export interface ResearchState {
  nodes: Catalog;
  queue: Project[];
  researched: string[];
  playerClass: string;
  researchGoalId: string | null;
}

// Presentation only. Prerequisites, prices and class access always come from the server.
const branches: Record<string, Record<string, string>> = {
  Construction: {
    QUEUE_1: "+1 waiting slot",
    QUEUE_2: "+1 waiting slot",
    QUEUE_3: "+1 waiting slot",
  },
  Economy: {
    PRODUCTION_1: "Shield Generator",
    ASSEMBLY: "−10% ship time",
    INDUSTRIAL: "−10% build time",
    PRODUCTION_2: "All resources",
  },
  Specialization: {
    HARVESTER_PROD: "Harvester",
    COMMANDER_ATTACK_1: "No bonus yet",
    BASTION_SHIELD_1: "No bonus yet",
  },
  Exploration: {
    PROSPECTING: "Survey signals",
    CARGO_RACKS: "+10% Miner cargo",
    SALVAGE: "+50% salvage speed",
  },
  Mining: {
    EXCAVATION: "+25% mining speed",
    COMPRESSION: "+25% ore capacity",
    ANALYSIS: "+50% discovery",
    DEEP_MINING: "Unlock Excavators",
  },
  Administration: {
    PLANNING: "Empire & templates",
    AUTO_BUILD: "Build offline",
    AUTO_SHIPS: "Replace lost ships",
  },
  Logistics: {
    REGIONAL: "Manage in bulk",
    LOGISTICS: "Sync fleet arrivals",
    AUTO_FREIGHT: "Balance resources",
    FAST_FREIGHT: "2× freight speed",
  },
};

const entries = Object.entries(branches).flatMap(([branch, items]) =>
  Object.entries(items).map(([id, label]) => ({ id, branch, label })),
);
const meta = new Map(entries.map((item) => [item.id, item]));
export const illustration = (id: string) =>
  meta.has(id) ? "/research/" + id.toLowerCase() + ".webp" : "/buildings/research_lab.webp";
export const benefit = (id: string, node: Technology) =>
  node.productionPercent
    ? "+" + node.productionPercent + "% production"
    : (meta.get(id)?.label ?? node.benefits);

// Older balance presets and stored receipts still name two retired hulls.
export function projectEffect(text: string) {
  if (text === "Unlocks Heavy Cruiser ship type." || text === "Unlocks Heavy Defender ship type.")
    return "This project currently grants no combat bonus or new ships. Your class and Shipyard level determine which warships you can build.";
  return text;
}

export function elapsedTime(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return (
    [
      Math.floor(s / 3600) && Math.floor(s / 3600) + "h",
      Math.floor((s % 3600) / 60) && Math.floor((s % 3600) / 60) + "m",
      s % 60 && (s % 60) + "s",
    ]
      .filter(Boolean)
      .join(" ") || "0s"
  );
}

export function remaining(project: Project, now: number) {
  return Math.max(0, Math.ceil((Date.parse(project.finishedAt) - now) / 1000));
}

// Postorder keeps requirements ahead of their children and counts a shared ancestor once.
export function routeTo(nodes: Catalog, target: string) {
  const path: string[] = [];
  const seen = new Set<string>();
  function visit(id: string) {
    if (seen.has(id) || !Object.hasOwn(nodes, id)) return;
    seen.add(id);
    nodes[id].requirements.forEach(visit);
    path.push(id);
  }
  visit(target);
  return path;
}

export function plan(state: ResearchState, path: string[], now: number) {
  const active = state.queue[0];
  const pending = path.filter((id) => !state.researched.includes(id));
  const unpaid = pending.filter((id) => id !== active?.nodeId);
  const next = unpaid.find((id) =>
    state.nodes[id].requirements.every((req) => state.researched.includes(req)),
  );
  return {
    next,
    count: pending.length,
    cost: unpaid.reduce((sum, id) => sum + state.nodes[id].costFlux, 0),
    seconds:
      unpaid.reduce((sum, id) => sum + state.nodes[id].buildTimeInSeconds, 0) +
      (active && pending.includes(active.nodeId) ? remaining(active, now) : 0),
  };
}

export function layout(nodes: Catalog, playerClass: string) {
  const available = (id: string) =>
    !nodes[id].classes.length || nodes[id].classes.includes(playerClass);
  const ids = [...meta.keys()].filter((id) => Object.hasOwn(nodes, id));
  ids.push(...Object.keys(nodes).filter((id) => !meta.has(id)));
  const visible = ids.filter((id) => routeTo(nodes, id).every(available));
  const positions = new Map<string, { tier: number; row: number }>();
  const groups = new Map<string, string[]>();
  const lanes = new Map<string, Map<number, string[]>>();
  let tiers = 0,
    rows = 0;
  for (const id of visible) {
    const branch = meta.get(id)?.branch ?? "Other";
    if (!groups.has(branch)) groups.set(branch, []);
    groups.get(branch)!.push(id);
    // Compact related branches into the same horizontal band on wide screens.
    const lane =
      branch === "Specialization" ? "Economy" : branch === "Logistics" ? "Administration" : branch;
    if (!lanes.has(lane)) lanes.set(lane, new Map());
    const depths = new Map<string, number>();
    for (const step of routeTo(nodes, id))
      depths.set(step, 1 + Math.max(0, ...nodes[step].requirements.map((r) => depths.get(r) ?? 0)));
    const tier = depths.get(id)!;
    tiers = Math.max(tiers, tier);
    const columns = lanes.get(lane)!;
    if (!columns.has(tier)) columns.set(tier, []);
    columns.get(tier)!.push(id);
  }
  for (const [lane, columns] of lanes) {
    const height = Math.max(...Array.from(columns.values(), (v) => v.length));
    for (const [tier, column] of columns) {
      // Keep freight aligned with its regional prerequisite at the foot of the branch.
      const offset = height - column.length;
      const bottom =
        lane === "Administration" && column.some((id) => meta.get(id)?.branch === "Logistics");
      const first = rows + 1 + (bottom ? offset : Math.floor(offset / 2));
      column.forEach((id, index) => positions.set(id, { tier, row: first + index }));
    }
    rows += height;
  }
  for (const group of groups.values())
    group.sort((a, b) => positions.get(a)!.tier - positions.get(b)!.tier);
  return { visible, groups, positions, tiers, rows };
}
