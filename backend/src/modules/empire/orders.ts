import { deferred } from "../jobs/health";
import { command, type CommandTx } from "../../lib/command";
import { isAdaptivePlan, outpostPrerequisite } from "../templates/basicOutpost";
import { Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { constructionQueue, buildings, ships } from "../../config/balance";
import { constructionQuote } from "../buildings/buildings.config.service";
import { getShipConfig } from "../ships/ships.config.service";
import { materials } from "../mining/rules";
import { getTemplates } from "../templates/templates.service";
import { holdings, lockHoldings, saveStocks, type World } from "./holdings";

export type Plan = {
  id: string;
  name: string;
  tagId: string | null;
  buildings: string[];
  ships: Record<string, number>;
};
export function assignment(p: Pick<World, "planId" | "tagIds">, plans: Plan[]) {
  if (p.planId) return plans.find((t) => t.id === p.planId);
  const matches = plans.filter((t) => t.tagId && p.tagIds.includes(t.tagId));
  return matches.length === 1 ? matches[0] : undefined;
}

type BuildState = Pick<
  World,
  "buildings" | "population" | "storageCapacity" | "titanium" | "silicate" | "isotope"
> & {
  construction: { type: string; level: number }[];
};

export function nextUpgrade(p: BuildState, plan: Plan) {
  const level = { ...p.buildings };
  for (const item of p.construction) level[item.type] = item.level;
  const seen: Record<string, number> = {};
  const next = plan.buildings.find((type) => {
    seen[type] = (seen[type] || 0) + 1;
    return seen[type] > (level[type] || 0);
  });
  if (!next || !isAdaptivePlan(plan.buildings)) return next;
  // Housing can itself require a storage upgrade on a captured planet.
  let type = next;
  while (true) {
    const prerequisite = outpostPrerequisite(
      type,
      (level[type] || 0) + 1,
      p.population,
      p.storageCapacity,
      p,
    );
    if (
      !prerequisite ||
      prerequisite === type ||
      p.construction.some((q) => q.type === prerequisite) ||
      (level[prerequisite] || 0) >= buildings[prerequisite].maxLevel
    )
      return type;
    type = prerequisite;
  }
}

type Price = { titanium: number; silicate: number; isotope: number; population?: number };
function shortfall(p: World, cost: Price, n: number) {
  if (p.population < (cost.population || 0) * n) return "Housing full";
  for (const k of materials) if (p[k] < cost[k] * n) return "Not enough " + k;
}

export function buildingOrder(p: World, type: string, tech: Set<string>, auto: boolean) {
  const current = p.buildings[type] || 0;
  const level = current + 1 + p.construction.filter((b) => b.type === type).length;
  const government =
    (p.buildings.GOVERNMENT_BUILDING ?? 0) +
    p.construction.filter((b) => b.type === "GOVERNMENT_BUILDING").length;
  const config = constructionQuote(type, current, level, government, tech.has("INDUSTRIAL"));
  let reason: string | undefined;
  if (level > config.maxLevel) reason = "Max level reached";
  else if (config.requiredTech?.some((t) => !tech.has(t)))
    reason = "Missing research for " + config.name;
  else if (auto && config.cost.flux) reason = "Manual Flux order required";
  else if (p.population < (config.cost.population || 0)) reason = "Housing full";
  return { level, config, blocked: reason, reason: reason ?? shortfall(p, config.cost, 1) };
}

// Replenishment and freight must agree on which orders the shipyard can actually place.
export function shipOrder(
  p: World, type: string, target: number, exact: boolean, tech: Set<string>, playerClass: string | null,
) {
  const missing = exact
    ? target
    : target - (p.home[type] || 0) - (p.away[type] || 0) - (p.pending[type] || 0);
  const yard = p.buildings.SHIPYARD || 0;
  const config = getShipConfig(type, yard, undefined, tech.has("ASSEMBLY"));
  let blocked: string | undefined;
  if (p.siege) blocked = "Shipyard paused during siege";
  else if (config.allowedClasses && !config.allowedClasses.includes(playerClass || ""))
    blocked = "Class restricted · " + config.name;
  else if (config.requiredTech?.some((t) => !tech.has(t)))
    blocked = "Missing research for " + config.name;
  else if (yard < (config.requirements.SHIPYARD || 0)) blocked = "Shipyard level too low";
  return { missing, config, blocked };
}

// Show progress against the actual template levels. A higher level of one
// building cannot compensate for a missing level of another.
export function constructionStatus(p: World, plan: Plan | undefined, tech: Set<string>) {
  if (!plan) return;
  const left = { ...p.buildings };
  let done = 0;
  for (const type of plan.buildings) {
    if (left[type] > 0) {
      left[type]--;
      done++;
    }
  }
  const total = plan.buildings.length;
  if (p.construction.length) return { done, total };
  const next = nextUpgrade(p, plan);
  if (!next) return { done, total, status: "Plan complete" };
  const { config, level, reason } = buildingOrder(p, next, tech, p.autoBuild);
  return {
    done,
    total,
    status: !p.autoBuild
      ? reason || "Suggested upgrade"
      : tech.has("AUTO_BUILD")
        ? reason || "Ready for next check"
        : "Automation locked",
    next: config.name + " " + level,
  };
}

export type Action =
  | { kind: "upgrade"; type: string }
  | { kind: "ship"; type: string; quantity: number }
  | { kind: "next" | "fill" | "rebuild" | "auto" };
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export async function order(
  userId: string,
  ids: string[],
  action: Action,
  preview = false,
  expected?: Record<string, { queued: string[]; ships: Record<string, number> }>,
  outer?: CommandTx,
) {
  return command(
    outer,
    async (tx) => {
      if (!preview) await lockHoldings(tx, userId, ids);
      const now = new Date();
      const { rows, owner } = await holdings(userId, tx, ids, now);
      const solo = action.kind === "upgrade" || action.kind === "ship";
      const plans = solo ? [] : await getTemplates(userId, tx);
      const research = owner.researchedNodes.map((n) => n.nodeId);
      const tech = new Set(research);
      const { maxBuildQueue } = constructionQueue(research);
      if (action.kind === "fill" && !tech.has("PLANNING"))
        throw new Error("Research Construction Planning first.");
      const auto = action.kind === "auto";
      const builds: Prisma.BuildingQueueCreateManyInput[] = [];
      const batches: Prisma.ShipQueueCreateManyInput[] = [];
      const changed: World[] = [];
      let flux = 0;
      const result = rows.map((p) => {
        const plan = assignment(p, plans);
        const notes: string[] = [];
        const queued: string[] = [];
        const before = { ...p };
        const approved = expected?.[p.id];
        const quantities: Record<string, number> = {};
        const fail = (msg: string) => {
          notes.push(msg);
          return false;
        };
        function spend(cost: Price, n: number) {
          for (const k of materials) p[k] -= cost[k] * n;
          p.population -= (cost.population || 0) * n;
        }
        function build(type: string) {
          if (!own(buildings, type)) return fail("Unknown building");
          if (p.construction.length >= maxBuildQueue)
            return fail(
              maxBuildQueue === 1
                ? "Construction in progress. Wait for it to finish before starting another build."
                : `Queue is full (max ${maxBuildQueue} buildings)`,
            );
          const { level, config, reason } = buildingOrder(p, type, tech, auto);
          if (reason) return fail(reason);
          const cost = config.cost;
          spend(cost, 1);
          flux += cost.flux;
          const prev = p.construction[p.construction.length - 1];
          const start = Math.max(+now, prev?.finish ?? 0);
          const finish = start + config.buildTimeInSeconds * 1000;
          const position = (prev?.position ?? -1) + 1;
          p.construction.push({ type, level, finish, position });
          builds.push({
            planetId: p.id,
            buildingType: type,
            targetLevel: level,
            costFlux: cost.flux,
            costTitanium: cost.titanium,
            costSilicate: cost.silicate,
            costIsotope: cost.isotope,
            durationSec: config.buildTimeInSeconds,
            position,
            status: prev ? "PENDING" : "BUILDING",
            startedAt: new Date(start),
            finishedAt: new Date(finish),
          });
          queued.push(config.name + " " + level);
          return true;
        }
        function train(type: string, target: number, exact: boolean) {
          if (!own(ships, type) || !Number.isSafeInteger(target) || target < 1)
            return fail("Invalid ship or quantity");
          const { missing, config, blocked } = shipOrder(p, type, target, exact, tech, owner.playerClass);
          if (missing <= 0) return;
          if (blocked) return fail(blocked);
          const cost = config.cost;
          // A stockpile may grow while the player studies the preview. Never
          // spend the new materials on extra ships or newly affordable steps.
          const limit = approved ? (approved.ships?.[type] ?? 0) : missing;
          if (!Number.isSafeInteger(limit) || limit < 1) return;
          let n = Math.min(missing, limit);
          if (!exact) {
            for (const k of [...materials, "population"] as const)
              if (cost[k]) n = Math.min(n, Math.floor(p[k] / cost[k]!));
            if (!n)
              return fail(
                p.population < (cost.population || 0) ? "Housing full" : "Insufficient resources",
              );
          }
          const reason = shortfall(p, cost, n);
          if (reason) return fail(reason);
          spend(cost, n);
          if (n < missing) fail("Partial rebuild");
          const position = ++p.yardPosition;
          batches.push({
            planetId: p.id,
            shipType: type,
            quantity: n,
            costTitanium: cost.titanium * n,
            costSilicate: cost.silicate * n,
            costIsotope: cost.isotope * n,
            durationSec: config.buildTimeInSeconds,
            position,
            status: position ? "PENDING" : "BUILDING",
            startedAt: position ? null : now,
          });
          quantities[type] = n;
          queued.push(config.name + " ×" + n);
        }

        if (action.kind === "upgrade") build(action.type);
        else if (action.kind === "ship") train(action.type, action.quantity, true);
        else if (!plan) fail("Assign one template");
        else {
          if (
            action.kind === "next" ||
            action.kind === "fill" ||
            (auto && p.autoBuild && tech.has("AUTO_BUILD"))
          ) {
            do {
              if (approved && queued.length >= approved.queued?.length) break;
              const type = nextUpgrade(p, plan);
              if (!type) {
                if (!queued.length) fail("Construction complete");
                break;
              }
              if (!build(type)) break;
            } while (action.kind !== "next" && p.construction.length < maxBuildQueue);
          }
          if (action.kind === "rebuild" || (auto && p.autoShips && tech.has("AUTO_SHIPS"))) {
            for (const [type, count] of Object.entries(plan.ships))
              if (count > 0) train(type, count, false);
          }
        }
        if (queued.length) changed.push(p);
        else if (!notes.length) fail("Fleet at target");
        return {
          id: p.id,
          name: p.name,
          queued,
          ships: quantities,
          notes: [...new Set(notes)],
          cost: materials.map((k) => before[k] - p[k]),
          crew: before.population - p.population,
        };
      });
      if (
        !preview &&
        expected &&
        result.some((r) => JSON.stringify(r.queued) !== JSON.stringify(expected[r.id]?.queued))
      )
        throw new Error("Queues or resources changed. Close this preview and review fresh orders.");
      if (!preview) {
        if (flux) {
          if (
            !(
              await tx.user.updateMany({
                where: { id: userId, flux: { gte: flux } },
                data: { flux: { decrement: flux } },
              })
            ).count
          )
            throw new Error("Not enough Flux");
        }
        await saveStocks(tx, changed, now);
        if (changed.length) {
          const population = JSON.stringify(
            changed.map(({ id, population }) => ({ id, population })),
          );
          await tx.$executeRaw`UPDATE "Planet" p SET population=r.population FROM jsonb_to_recordset(${population}::jsonb) r(id text,population int) WHERE p.id=r.id`;
        }
        if (auto)
          await tx.planet.updateMany({
            where: {
              id: { in: ids },
              ownerId: userId,
              OR: [{ autoBuild: true }, { autoShips: true }],
            },
            data: { nextAutomation: new Date(+now + 60000) },
          });
      }
      if (solo && !preview && !changed.length)
        throw new Error(result[0]?.notes[0] || "Planet not available");
      const single = solo && !preview && ids.length === 1;
      const item = single
        ? builds.length
          ? await tx.buildingQueue.create({ data: builds[0] })
          : await tx.shipQueue.create({ data: batches[0] })
        : undefined;
      if (!preview && !single) {
        if (builds.length) await tx.buildingQueue.createMany({ data: builds });
        if (batches.length) await tx.shipQueue.createMany({ data: batches });
      }
      return { result, item, flux };
    },
    { timeout: 20000 },
  );
}

export async function automate() {
  const due = await prisma.planet.findMany({
    where: { nextAutomation: { lte: new Date() } },
    select: { id: true, ownerId: true },
    orderBy: [{ nextAutomation: "asc" }, { id: "asc" }],
    take: 150,
  });
  const groups = new Map<string, string[]>();
  for (const p of due) {
    if (!groups.has(p.ownerId)) groups.set(p.ownerId, []);
    groups.get(p.ownerId)!.push(p.id);
  }
  for (const [userId, ids] of groups) {
    try {
      await order(userId, ids, { kind: "auto" });
    } catch (e) {
      deferred("production");
      console.error("Automation deferred", e);
      await prisma.planet.updateMany({
        where: { ownerId: userId, id: { in: ids }, nextAutomation: { lte: new Date() } },
        data: { nextAutomation: new Date(Date.now() + 60000) },
      });
    }
  }
}
