import { build, frontier, mining, research, supply, train, type Propose } from "./economy";
import { cooperate, explore, respond } from "./military";
import { assess, preference } from "./strategy";
import type { View } from "./observe";
import { actionKey, random, rank, type Choice } from "./rules";

// Optional systems fail independently. Only the executor can issue commands.
export const capabilities: Record<string, Propose> = {
  build,
  train,
  research,
  mining,
  frontier,
  supply,
  explore,
  respond,
  cooperate,
};
export const controllerVersion = 6;
export function plan(v: View, seed: string, version: string) {
  const strategy = assess(v);
  v = { ...v, strategy };
  const candidates: Choice[] = [],
    notes: string[] = [];
  if (strategy.fortify && strategy.enemy)
    notes.push(
      "Preparing for " + strategy.enemy.name + " · " + strategy.enemy.weapons + " weapons",
    );
  if (strategy.preparing)
    notes.push("Before logout · next visit in ~" + Math.ceil(strategy.horizon / 60) + " min");
  if (strategy.recovering) notes.push("Rebuilding the home fleet before expansion");
  if (strategy.attrition) notes.push("Ship losses are outpacing replacements");
  if (strategy.rival) notes.push("Recent scan shows a stronger nearby fleet");
  if (strategy.losing) notes.push("Recent raids lost materials after replacements");
  if (strategy.overflow) notes.push("Ore lost to storage limits · avoid more holds");
  for (const [name, propose] of Object.entries(capabilities)) {
    const local: Choice[] = [];
    try {
      propose(v, local, notes);
      for (const c of local) {
        if (c.action.kind === "fleet" && v.until && (v.launchAt ?? 0) >= v.until) continue;
        candidates.push({ ...c, value: c.value + preference(v, strategy, c) });
      }
    } catch {
      notes.push(name + " temporarily unavailable");
    }
  }
  const spread = [44, 28, 17, 10][strategy.grade];
  const recent = v.memory.recent ?? [];
  const choices = candidates.filter((c) => {
    const cooldown = recent.find(
      (m) =>
        m.key === "backoff/" + actionKey(c.action) &&
        v.now - m.at < (c.subject ? 45 * 60000 : 90000),
    );
    if (cooldown) notes.push("Cooling down · " + c.reason);
    return !cooldown;
  });
  const ranked = rank(choices, v.policy, seed, spread);
  const hesitated =
    ranked.length > 0 && ranked[0].value < 100 && random(seed + "/miss")() < spread / 490;
  const picked = hesitated ? undefined : ranked[0];
  if (hesitated) notes.push("Deferred a non-urgent choice");
  const { p } = v;
  return {
    controllerVersion,
    at: v.now,
    seed,
    version,
    spread,
    planetId: p.id,
    picked,
    policy: v.policy,
    goal: notes.some((n) => n.includes("Colony Ship"))
      ? "Save for a Colony Ship"
      : (picked?.reason ?? v.memory.goal),
    evidence: {
      strategy,
      name: p.name,
      x: p.x,
      y: p.y,
      titanium: Math.floor(p.titanium),
      silicate: Math.floor(p.silicate),
      isotope: Math.floor(p.isotope),
      flux: v.flux,
      ships: p.home,
      slots: v.maxBuildQueue - p.construction.length,
      incoming: p.incoming,
      siege: !!p.siege,
      fields: v.fields
        .slice(0, 20)
        .map((f) => ({ id: f.id, x: f.x, y: f.y, available: f.available, miners: f.miners })),
    },
    notes: [...v.faults.map((n) => n + " unavailable"), ...notes].slice(0, 9),
    choices,
    alternatives: ranked.slice(0, 4).map(({ score, reason }) => ({ score, reason })),
  };
}
export type Decision = ReturnType<typeof plan>;
