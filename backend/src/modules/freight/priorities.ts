import { constructionQueue, ships } from "../../config/balance";
import { assignment, buildingOrder, nextUpgrade, shipOrder, type Plan } from "../empire/orders";
import type { World } from "../empire/holdings";
import { empty, materials, total, type Ore } from "../mining/rules";
import { storageLimit } from "../resources/storage";
import { ore, travel, type Port } from "./freight";

type Key = keyof Ore;
type Job = { name: string; deadline: number; cost: Ore };
type Load = { at: number; cargo: Ore; planned: boolean };
type Owner = { playerClass: string | null; researchedNodes: { nodeId: string }[] };

// Times are seconds from this freight check. Queued work has already been paid for.
// The deadline is when work runs out, even when the queue has no free slot today.
export function workFor(ports: Port[], plans: Plan[], owner: Owner, now: Date) {
  const tech = new Set(owner.researchedNodes.map((n) => n.nodeId));
  const { maxBuildQueue } = constructionQueue([...tech]);
  const until = (finish: number) => Math.max(0, Math.ceil((finish - +now) / 1000));
  const work = new Map<string, Work>();
  for (const port of ports) {
    const p = port.p;
    const plan = assignment(p, plans);
    if (!plan) continue;
    const jobs: Job[] = [];
    let crew = p.population;
    const next = nextUpgrade(p, plan);
    if (next) {
      const { config, blocked, level } = buildingOrder(p, next, tech, p.autoBuild);
      const cost = config.cost;
      if (blocked || materials.some((k) => cost[k] > storageLimit(p, k))) port.next = null;
      if (p.autoBuild) {
        if (port.next && tech.has("AUTO_BUILD") && p.construction.length <= maxBuildQueue) {
          const last = p.construction[p.construction.length - 1];
          jobs.push({ name: config.name + " " + level, cost, deadline: last ? until(last.finish) : 0 });
          crew -= cost.population || 0;
        }
        // Only manual plans retain the original suggestion-based savings target.
        port.next = null;
      }
    }
    if (p.autoShips && tech.has("AUTO_SHIPS") && (!p.yard || p.yardFinish !== null)) {
      for (const [type, target] of Object.entries(plan.ships)) {
        if (!Object.prototype.hasOwnProperty.call(ships, type) || !Number.isSafeInteger(target)) continue;
        const { missing, config, blocked } = shipOrder(p, type, target, false, tech, owner.playerClass);
        if (blocked || missing <= 0) continue;
        // Fund one automation interval, bounded by the actual target, crew and tanks.
        const cost = config.cost;
        let batch = Math.min(missing, Math.ceil(60 / Math.max(1, config.buildTimeInSeconds)));
        if (cost.population) batch = Math.min(batch, Math.floor(crew / cost.population));
        for (const k of materials)
          if (cost[k]) batch = Math.min(batch, Math.floor(storageLimit(p, k) / cost[k]));
        if (!batch) continue;
        jobs.push({
          name: "Shipyard · " + config.name + " ×" + batch,
          cost: ore((k) => cost[k] * batch),
          deadline: p.yardFinish ? until(p.yardFinish) : 0,
        });
        break;
      }
    }
    if (jobs.length) work.set(p.id, new Work(p, jobs));
  }
  return work;
}

export class Work {
  private loads: Load[] = [];
  private jobs: Job[];

  constructor(private p: World, jobs: Job[]) {
    const spent = empty();
    // Reserve each resource once across both queues. Construction wins equal deadlines,
    // matching the order in which automation spends crew and materials.
    this.jobs = jobs.sort((a, b) => a.deadline - b.deadline).map((job) => ({
      ...job, cost: ore((k) => spent[k] += job.cost[k]),
    }));
  }

  expect(at: number, cargo: Ore, planned = false) {
    if (total(cargo)) this.loads.push({ at, cargo, planned });
  }

  private income(k: Key, at: number, includePlanned = false) {
    let n = Math.floor(at * this.p.production[k] / 3600);
    for (const load of this.loads)
      if (load.at <= at || (includePlanned && load.planned)) n += load.cargo[k];
    return n;
  }

  // Spending above this amount can be replaced before it would idle a local queue.
  reserve(k: Key) {
    return Math.max(0, ...this.jobs.map((j) => j.cost[k] - this.income(k, j.deadline)));
  }

  // Earliest start given production and deliveries. Bound comparisons of jobs that
  // would otherwise wait indefinitely to the first day of downtime.
  private idle(job: Job, cargo: Ore, arrival: number) {
    const ready = (at: number) => materials.every((k) =>
      this.p[k] + this.income(k, at) + (at >= arrival ? cargo[k] : 0) >= job.cost[k]);
    if (ready(job.deadline)) return 0;
    let low = job.deadline, high = low + 86400;
    while (high - low > 1) {
      const mid = Math.floor((high + low) / 2);
      if (ready(mid)) high = mid;
      else low = mid;
    }
    return high - job.deadline;
  }

  shipment(from: Port, to: Port, available: Ore, budget: number) {
    const seconds = travel(from.p, this.p);
    const cargo = empty();
    const names: string[] = [];
    for (const job of this.jobs) {
      const at = Math.max(job.deadline, seconds);
      let useful = false;
      for (const k of materials) {
        // A slower, complete shipment may have won over a faster partial one.
        // Never order those same materials twice during one planning pass.
        const needed = job.cost[k] - this.p[k] - this.income(k, at, true) - cargo[k];
        const room = storageLimit(this.p, k) - this.p[k] -
          Math.max(to.inbound[k], this.income(k, seconds)) - cargo[k];
        const amount = Math.min(needed, available[k] - cargo[k], room, budget);
        if (amount <= 0) continue;
        cargo[k] += amount;
        budget -= amount;
        useful = true;
      }
      if (useful) names.push(job.name);
    }
    if (!total(cargo)) return;
    const saved = this.jobs.reduce((n, job) =>
      n + this.idle(job, empty(), 0) - this.idle(job, cargo, seconds), 0);
    return { cargo, seconds, saved, reason: names.join(" · ") };
  }
}
