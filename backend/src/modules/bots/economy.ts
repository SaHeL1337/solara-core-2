import { limitFor, routes, suggest, weather } from "../frontier/expedition";
import { fighterPlan } from "../frontier/pirates";
import { mines, trading } from "../../config/balance";
import { materials, equipment, total, empty } from "../mining/rules";
import { isGood } from "../market/rules";
import { assess, count, stage, deployable } from "./strategy";
import type { View } from "./observe";
import type { Choice } from "./rules";

export type Propose = (view: View, choices: Choice[], notes: string[]) => void;
const level = (v: View, k: string) => (v.builds[k]?.targetLevel ?? 1) - 1;
const developing = (v: View) => {
  const a = v.strategy ?? assess(v);
  if (
    a.danger ||
    (a.fortify && count(v, "SENTINEL") + 3 * count(v, "BULWARK") < Math.min(stage(v), a.guards)) ||
    v.policy.disabled.includes("Expand") ||
    v.policy.disabled.includes("Ships") ||
    v.rows.some((q) => q.pending.COLONY_SHIP || q.away.COLONY_SHIP || q.home.COLONY_SHIP)
  )
    return false;
  const threshold =
    (
      { Pioneer: 7, Builder: 10, Trader: 12, Miner: 14, Raider: 14, Defender: 13 } as Record<
        string,
        number
      >
    )[v.style] ?? 12;
  const young = v.rows.filter((q) => mines.some((m) => (q.buildings[m] || 0) < 4)).length;
  const stretched = young >= (v.style === "Pioneer" ? 3 : 1);
  const expansionStage = Math.max(7, threshold - (a.grade === 3 ? 3 : a.grade === 2 ? 1 : 0));
  return stage(v) >= expansionStage && !stretched && !v.alerts.sieges.length;
};
const colony = (v: View) => developing(v) && count(v, "COLONY_SHIP") === 0 && v.license.free > 0;
const roomNeeded = (v: View) =>
  materials.some((k) => (v.hulls.COLONY_SHIP?.cost[k] ?? 0) > v.p.storageCapacity);
const escort = (v: View) =>
  v.style === "Pioneer" ? 10 : v.style === "Builder" ? 12 : stage(v) * 2;
const ready = (v: View) =>
  colony(v) &&
  count(v, "FIGHTER") >= escort(v) &&
  v.p.population >= (v.hulls.COLONY_SHIP?.cost.population ?? 0);
const saving = (v: View) => ready(v) && !roomNeeded(v) && v.hulls.COLONY_SHIP?.meetsRequirements;
// Include deliveries already promised to this planet when deciding what to seek.
// An open offer only reserves space. It may never be accepted.
function colonyNeeds(v: View) {
  const { p } = v;
  const needs = empty();
  for (const k of materials) {
    const inbound =
      v.market?.mine.reduce(
        (n, m) => n + (m.phase === "TRANSIT" && m.receive === k ? m.receiveAmount : 0),
        0,
      ) ?? 0;
    needs[k] = Math.max(
      0,
      v.hulls.COLONY_SHIP.cost[k] - p[k] - (v.freight?.origin.inbound[k] ?? 0) - inbound,
    );
  }
  const time = (k: keyof typeof needs) => needs[k] / Math.max(1, p.production[k]);
  const target = [...materials].sort((a, b) => time(b) - time(a))[0];
  return { needs, target };
}

const describe = (
  cost: Record<string, number> | { titanium: number; silicate: number; isotope: number },
  n = 1,
) =>
  materials
    .filter((k) => cost[k])
    .map((k) => cost[k] * n + " " + k)
    .join(", ");
const recent = (v: View, key: string, minutes: number) =>
  v.memory.recent?.some((m) => m.key === key && v.now - m.at < minutes * 60000);

export const build: Propose = (v, out, notes) => {
  const { p, style, builds } = v;
  const s = stage(v);
  if (p.construction.length >= v.maxBuildQueue) return;
  const a = v.strategy ?? assess(v);
  const threatened = a.danger || a.fortify;
  const yardDemand = !!p.yard || a.busy || a.winning || threatened;
  const housing =
    p.population < Math.max(75, Math.min(p.populationCapacity * 0.4, a.crew + 35)) &&
    !p.construction.some((q) => q.type === "HOUSING_BLOCK");
  const storage =
    (!p.construction.some((q) => q.type === "STORAGE") &&
      ((a.overflow && p.storage >= 65) || (a.preparing && p.fill < a.horizon && p.storage > 55))) ||
    (colony(v) && roomNeeded(v)) ||
    mines.some((k) => materials.some((m) => builds[k]?.cost[m] > p.storageCapacity));
  const targets: Record<string, number> = {
    SHIPYARD:
      s >= 2 || (s >= 1 && ["Miner", "Raider"].includes(style))
        ? 1 + Math.floor(s / (yardDemand ? 1.65 : 3))
        : 0,
    STORAGE:
      storage || p.storage >= (a.industrial ? 74 : 83)
        ? level(v, "STORAGE") + 1
        : Math.floor(s / 4),
    HOUSING_BLOCK: housing ? level(v, "HOUSING_BLOCK") + 1 : 0,
    GOVERNMENT_BUILDING: Math.floor(s / 3),
    TRADING_HUB: s >= (style === "Trader" ? 1 : 3) ? 1 + Math.floor(s / 6) : 0,
    PLANETARY_DEFENSE:
      s >= 3
        ? Math.floor(s / (a.defensive || a.fortify ? 2 : a.grade === 3 ? 3 : 5)) +
          (threatened ? 2 : 0)
        : 0,
    SHIELD_GENERATOR: Math.floor(s / (a.defensive || a.fortify ? 3 : threatened ? 5 : 10)),
  };
  for (const [type, b] of Object.entries(builds)) {
    const { cost: c, targetLevel: n } = b;
    if (
      n > b.maxLevel ||
      b.missingTech?.length ||
      c.population > p.population ||
      c.flux > v.flux ||
      materials.some((k) => p[k] < c[k])
    )
      continue;
    const i = mines.findIndex((k) => k === type);
    if (s < 1 && (i < 0 || n > 1)) continue;
    let value = 0,
      reason = "Develop the colony";
    if (i >= 0 && n <= s + 2) {
      value =
        (n === 1 ? 138 : 77) -
        (n - 1 - s) * 18 +
        (p[materials[i]] < c[materials[i]] * 2 ? 6 : 0) +
        (a.economy ? 12 : style === "Builder" ? 5 : 0);
      reason = "Increase " + materials[i] + " production";
    } else if (n <= targets[type]) {
      value =
        type === "SHIPYARD" && n === 1
          ? 113
          : (type === "STORAGE" && storage) || type === "HOUSING_BLOCK"
            ? 111
            : type === "PLANETARY_DEFENSE" && a.danger
              ? 106
              : type === "TRADING_HUB" && n === 1
                ? 96
                : 81 - (n - 1) * 2;
      reason =
        type === "STORAGE"
          ? "Make room for larger orders"
          : type === "HOUSING_BLOCK"
            ? "Free up crew capacity"
            : type === "SHIPYARD"
              ? "Unlock more hulls"
              : reason;
    } else if (s >= 8 && n <= s / 2 && !(type in targets) && i < 0 && b.productionIncrease > 0)
      value = 54;
    else if (s >= 30 && n <= s && i < 0) value = 42;
    if (!value) continue;
    if (type === "SHIPYARD" && yardDemand) value += 16;
    if (type === "PLANETARY_DEFENSE" || type === "SHIELD_GENERATOR")
      value += a.defensive ? 22 : threatened ? 15 : 0;
    if (type === "TRADING_HUB" && (a.economy || style === "Pioneer")) value += 10;
    if (saving(v) && type !== "HOUSING_BLOCK") {
      // A funded colony should not leave every construction slot vacant.
      if (
        materials.some((k) => p[k] - c[k] < v.hulls.COLONY_SHIP.cost[k]) ||
        p.population - c.population < (v.hulls.COLONY_SHIP.cost.population ?? 0)
      )
        continue;
    }
    out.push({
      activity: "Build",
      action: { kind: "upgrade", type, level: n },
      value,
      reason: b.name + " " + n + " · " + reason + " · " + describe(c),
    });
  }
  if (!out.some((c) => c.activity === "Build")) {
    if (saving(v)) {
      const { needs, target } = colonyNeeds(v);
      notes.push(
        "Saving for a Colony Ship · " +
          (needs[target]
            ? needs[target] + " " + target + " still needed"
            : "awaiting delivery or yard"),
      );
    } else notes.push("No affordable priority upgrade");
  }
};

export const train: Propose = (v, out) => {
  const { p } = v,
    s = stage(v);
  if (p.siege || s < 1) return;
  const a = v.strategy ?? assess(v);
  const queued = Object.entries(p.pending).reduce(
    (n, [k, q]) => n + q * (v.hulls[k]?.buildTimeInSeconds ?? 0),
    0,
  );
  // Limit work committed ahead of the next visit. An expensive hull should
  // never sit in front of an emergency rebuild just because a license is free.
  const window = a.preparing ? Math.min(8 * 3600, a.horizon) : [240, 480, 900, 1500][a.grade];
  if (queued >= window || p.pending.COLONY_SHIP) return;
  const expanding = saving(v);
  const gear = equipment(v.research.researched, v.research.playerClass);
  const goals: Record<string, number> = {
    MINER: count(v, "MINER") + a.miningGrowth,
    EXCAVATOR:
      a.busy && a.industrial
        ? count(v, "EXCAVATOR") +
          Math.floor((a.miningGrowth * gear.MINER.capacity) / gear.EXCAVATOR.capacity)
        : 0,
    FIGHTER: s >= 2 ? Math.max(a.fighters, colony(v) ? escort(v) : 0) : 0,
    SENTINEL: s >= 4 ? a.guards : 0,
    BULWARK: a.bulwarks,
    SCANNER:
      s >= 3
        ? Math.max(
            Math.ceil(s * (a.aggressive ? 1.5 : 1)),
            a.fortify || a.grade >= 2 ? Math.min(12, s * 2) : 0,
          )
        : 0,
    COLONY_SHIP: expanding ? 1 : 0,
  };
  for (const [type, h] of Object.entries(v.hulls)) {
    const colonyShip = type === "COLONY_SHIP";
    const miner = type === "MINER" || type === "EXCAVATOR";
    const guard = type === "SENTINEL" || type === "BULWARK";
    if (!h.meetsRequirements || (expanding && !colonyShip) || (p.pending[type] && !a.preparing))
      continue;
    const owned = count(v, type);
    const desired =
      goals[type] ??
      (h.offense > 0 ? Math.floor(s / ((guard && a.defensive) || a.aggressive ? 1.5 : 3)) : 0);
    if (owned >= desired) continue;
    const capacity = Math.min(
      ...materials.map((k) => (h.cost[k] ? Math.floor(p[k] / h.cost[k]) : Infinity)),
    );
    const crew = h.cost.population
      ? Math.floor(
          (p.population - (colonyShip ? 0 : Math.min(20, Math.floor(p.population * 0.15)))) /
            h.cost.population,
        )
      : Infinity;
    const fraction = a.recovering || a.preparing ? 0.65 : [0.22, 0.32, 0.44, 0.55][a.grade];
    const budget = colonyShip
      ? capacity
      : Math.min(capacity, Math.max(1, Math.floor(capacity * fraction)));
    const duration = Math.max(1, Math.floor((window - queued) / Math.max(1, h.buildTimeInSeconds)));
    const quantity = Math.min(desired - owned, crew, budget, duration);
    if (quantity < 1 || (p.pending[type] && quantity < Math.max(2, p.pending[type] * 0.25)))
      continue;
    let value = 56 + 26 * (1 - owned / desired);
    if (colonyShip) value = 124;
    else if (a.recovering && (guard || type === "FIGHTER")) value = guard ? 127 : 121;
    else if (type === "MINER" && !owned) value = 113;
    else if (type === "SCANNER" && owned < 3) value = 90;
    else if (a.danger && h.offense) value = guard ? 110 : 103;
    else if (guard && a.fortify)
      value = type === "BULWARK" && a.enemy?.weapons === "light" ? 102 : 98;
    else if (guard && a.grade >= 2 && owned < desired / 2) value = a.grade === 3 ? 94 : 86;
    else if (miner)
      value += (a.busy ? 24 : 0) + (a.industrial ? 9 : 0) + (type === "EXCAVATOR" ? 5 : 0);
    else if (guard && a.defensive) value += 21;
    else if (type === "FIGHTER")
      value += (a.aggressive ? 13 : 0) + (a.winning ? 19 : a.losing ? -10 : 0);
    out.push({
      activity: "Ships",
      value,
      reason:
        "Build " +
        quantity +
        " × " +
        h.name +
        " · " +
        owned +
        " of " +
        desired +
        " planned · " +
        describe(h.cost, quantity),
      action: { kind: "ship", type, quantity },
    });
  }
};

export const research: Propose = (v, out) => {
  const { research: r, flux, license, style, p } = v;
  const s = stage(v);
  const expand = developing(v) && !license.free && !license.reserved;
  const ports = v.rows.filter((q) => q.freightRole === "off" && !q.siege);
  if (r.researched.includes("AUTO_FREIGHT") && v.license.owned > 1 && ports.length)
    out.push({
      activity: "Freight",
      value: 91,
      reason: "Enable researched freight balancing on " + ports.length + " colonies",
      action: { kind: "balance", ids: ports.map((q) => q.id) },
    });
  if (expand && flux >= license.next)
    out.push({
      activity: "Expand",
      value: 105,
      reason: "Reserve capacity for a new colony · " + license.next + " Flux",
      action: { kind: "license", expected: license.total + 1 },
    });
  if (!r.queue.length) {
    for (const [type, t] of Object.entries(r.nodes)) {
      if (
        r.researched.includes(type) ||
        t.costFlux > flux ||
        t.requirements?.some((k) => !r.researched.includes(k)) ||
        (t.classes?.length && !(t.classes as string[]).includes(r.playerClass)) ||
        (expand && flux - t.costFlux < license.next)
      )
        continue;
      const value =
        type === "QUEUE_1"
          ? v.routine === "Casual"
            ? 113
            : 96
          : type === "PRODUCTION_1"
            ? 102
            : style === "Miner" &&
                [
                  "PROSPECTING",
                  "CARGO_RACKS",
                  "EXCAVATION",
                  "COMPRESSION",
                  "ANALYSIS",
                  "DEEP_MINING",
                ].includes(type)
              ? 98
              : type.startsWith("QUEUE")
                ? 87
                : 83;
      out.push({
        activity: "Research",
        value: value + (v.strategy?.preparing ? Math.min(17, t.buildTimeInSeconds / 120) : 0),
        reason: t.name + " · " + t.costFlux + " Flux",
        action: { kind: "research", type },
      });
    }
  }
  if (
    s >= 4 &&
    p.flux &&
    flux <
      Math.max(
        ...Object.entries(r.nodes).map(([k, t]) => (r.researched.includes(k) ? 0 : t.costFlux)),
        expand ? license.next : 0,
        15,
      ) &&
    !saving(v)
  ) {
    const amount = Math.min(
      Math.max(5, s),
      p.flux,
      ...materials.map((k) => Math.floor((p[k] - 400) / trading.fluxBaseRatio[k])),
    );
    if (amount > 0)
      out.push({
        activity: "Trade",
        value: expand ? 91 : 72,
        reason: "Exchange for " + amount + " Flux toward " + (expand ? "a license" : "research"),
        action: { kind: "exchange", amount },
      });
  }
  if (
    s >= 6 &&
    r.researched.includes("AUTO_BUILD") &&
    !p.siege &&
    !saving(v) &&
    v.license.owned > 1
  ) {
    const ships = r.researched.includes("AUTO_SHIPS");
    if (!p.planId)
      out.push({
        activity: "Build",
        value: 86,
        reason: "Assign Basic Outpost to a growing colony",
        action: { kind: "assign", plan: "predefined-basic-outpost" },
      });
    else if (!p.autoBuild || (ships && !p.autoShips))
      out.push({
        activity: "Build",
        value: 87,
        reason: "Use researched construction automation",
        action: { kind: "automation", ships },
      });
  }
};

export const mining: Propose = (v, out, notes) => {
  const { p } = v;
  const gear = equipment(v.research.researched, v.research.playerClass);
  const type = p.home.EXCAVATOR ? "EXCAVATOR" : "MINER";
  const available = p.home[type] || 0;
  const { speed, rate: baseRate, capacity } = gear[type];
  if (!available) {
    notes.push("No idle Miners");
    return;
  }
  const priority = saving(v) ? colonyNeeds(v) : null;
  const launch = v.launchAt ?? v.now;
  for (const f of v.fields) {
    const rate =
      f.composition === "Salvage" && v.research.researched.includes("SALVAGE")
        ? Math.round(baseRate * 1.5)
        : baseRate;
    const distance = Math.hypot(f.x - p.x, f.y - p.y);
    if (
      distance > v.policy.range ||
      !f.available ||
      v.flights.some((m) => m.targetId === f.id && m.status !== "RETURNING")
    )
      continue;
    const travel = Math.ceil(distance / speed),
      arrival = launch + travel * 1000;
    if ((f.expiresAt && +f.expiresAt <= arrival) || (f.depletion && f.depletion <= arrival))
      continue;
    const remaining =
      f.available -
      f.demand.reduce(
        (n, d) => n + Math.min(d.room, (Math.max(0, arrival - d.start) * d.rate) / 60000),
        0,
      );
    const trip = (launch - v.now) / 1000 + 2 * travel + (capacity * 60) / rate;
    const fraction = (k: keyof typeof f.stock) => f.stock[k] / Math.max(1, total(f.stock));
    const room = (k: keyof typeof f.stock) =>
      Math.max(
        0,
        p.storageCapacity -
          p[k] -
          (p.marketRoom[k] ?? 0) -
          (v.freight?.origin.inbound[k] ?? 0) -
          (p.production[k] * trip) / 3600,
      );
    // A mostly metallic field can still be worthwhile when isotope is scarce.
    // Avoid sending more holds than the usable part of the deposit needs.
    const usefulLoad = Math.max(
      ...materials.map((k) => (fraction(k) > 0 ? room(k) / fraction(k) : 0)),
    );
    const qty = Math.min(available, Math.ceil(Math.min(remaining, usefulLoad) / capacity));
    if (qty <= 0) continue;
    const expected = Math.round(
      Math.min(qty * capacity, (remaining * qty * rate) / (qty * rate + f.rate)),
    );
    const usable = materials.reduce((sum, k) => sum + Math.min(room(k), expected * fraction(k)), 0);
    if (usable < 1) continue;
    const priorityShare = priority
      ? Math.min(
          fraction(priority.target),
          Math.max(
            0,
            priority.needs[priority.target] - (p.production[priority.target] * trip) / 3600,
          ) / Math.max(1, expected),
        )
      : 0;
    const urgency = materials.reduce(
      (n, k) =>
        n + (f.stock[k] / Math.max(1, total(f.stock))) * (p[k] < p.storageCapacity * 0.25 ? 18 : 0),
      0,
    );
    const value =
      68 +
      urgency +
      (f.rarity >= 4 ? 12 : 0) +
      (v.style === "Miner" ? 32 : 0) +
      Math.min(15, usable / 100) +
      70 * priorityShare -
      travel / 45 -
      25 * (1 - usable / (qty * capacity));
    out.push({
      activity: "Mining",
      subject: f.id,
      value,
      reason:
        qty +
        " × " +
        type +
        " → " +
        f.name +
        " [" +
        f.x +
        ", " +
        f.y +
        "] · ~" +
        expected +
        " ore · " +
        f.miners +
        " working · " +
        travel +
        "s away" +
        (priority && priorityShare > 0 ? " · " + priority.target + " for Colony Ship" : ""),
      action: {
        kind: "fleet",
        mission: "MINE",
        target: f.id,
        owner: null,
        siege: null,
        ships: { [type]: qty },
      },
    });
  }
  if (!out.some((c) => c.activity === "Mining"))
    notes.push("No field with room and time for a useful load");
};

export const supply: Propose = (v, out) => {
  const { p, market: m, freight: f } = v;
  if (p.siege || stage(v) < 2) return;
  const funding = saving(v) ? colonyNeeds(v) : null;
  const costs = v.hulls.COLONY_SHIP?.cost;
  // Protect near-term construction and paid fleet plans. Pending orders
  // have already been debited. A colony fund takes priority over all of these.
  const a = v.strategy ?? assess(v);
  const next = [...mines].sort((a, b) => level(v, a) - level(v, b))[0];
  const project = p.population < 75 ? "HOUSING_BLOCK" : p.storage >= 85 ? "STORAGE" : next;
  const type = a.danger || a.fortify ? "SENTINEL" : a.industrial ? "MINER" : "FIGHTER";
  const hull = v.hulls[type];
  const planned =
    type === "MINER"
      ? a.miningGrowth
      : (type === "SENTINEL" ? a.guards : a.fighters) - count(v, type);
  const batch = hull?.meetsRequirements ? Math.min(Math.max(0, planned), Math.max(3, stage(v))) : 0;
  const spare = (k: (typeof materials)[number]) =>
    funding
      ? p[k] - costs[k]
      : p[k] - (v.builds[project]?.cost[k] ?? 0) - (hull?.cost[k] ?? 0) * batch;
  const pressure = (k: (typeof materials)[number]) =>
    Math.min(
      1,
      (p[k] + (f?.origin.inbound[k] ?? 0) + p.production[k] / 2) /
        Math.max(1, p.storageCapacity - (p.marketRoom[k] ?? 0)),
    );
  const crowded = (k: (typeof materials)[number]) => pressure(k) >= 0.88;
  const target = funding?.target ?? [...materials].sort((a, b) => spare(a) - spare(b))[0];
  const surplus = [...materials].sort((a, b) => {
    const score = (k: typeof a) =>
      spare(k) + (spare(k) > 0 && crowded(k) ? p.storageCapacity * 0.25 : 0);
    return score(b) - score(a);
  })[0];
  const open = m?.mine.find((o) => o.phase === "OPEN");
  if (funding && open) {
    const blocked = materials.some((k) => p.storageCapacity - (p.marketRoom[k] ?? 0) < costs[k]);
    if (
      blocked ||
      !isGood(open.receive) ||
      open.receive === "flux" ||
      !funding.needs[open.receive] ||
      (open.receive !== target && !recent(v, "list", 60))
    ) {
      out.push({
        activity: "Trade",
        value: 115,
        reason: "Release a listing that no longer helps fund the Colony Ship",
        action: { kind: "cancel", offer: open.id },
      });
    }
    return;
  }
  if (spare(surplus) <= 0 || target === surplus) return;
  const goal = Math.min(
    p.storageCapacity * (crowded(surplus) ? 0.72 : 0.55),
    Math.max(1400, p[surplus] * (crowded(surplus) ? 0.7 : 0.53), p[target] - spare(target)),
  );
  const need =
    funding?.needs[target] ??
    Math.floor(goal - p[target] - (f?.origin.inbound[target] ?? 0) - (p.marketRoom[target] ?? 0));
  if (m) {
    if (
      open &&
      isGood(open.receive) &&
      open.receive !== "flux" &&
      (p[open.receive] > goal || open.receive !== target || open.send !== surplus) &&
      !recent(v, "list", 60)
    )
      out.push({
        activity: "Trade",
        value: 80,
        reason: "Withdraw the listing · local production covered the shortage",
        action: { kind: "cancel", offer: open.id },
      });
    // One outstanding commitment per hub. Empire-wide pacing also applies when
    // a seller rotates identities or splits a lot across multiple listings.
    if (!open && !m.mine.some((o) => o.phase === "TRANSIT") && !recent(v, "purchase", 25)) {
      const purchases: Choice[] = [];
      for (const o of m.offers) {
        const { give, want } = o;
        if (
          !isGood(give) ||
          !isGood(want) ||
          o.blocked ||
          (funding && (give === "flux" || want === "flux")) ||
          (give !== "flux" && give !== target)
        )
          continue;
        const overflow = want !== "flux" && crowded(want);
        if (want !== "flux" && !funding && want !== surplus && !overflow) continue;
        // An almost full warehouse can spend more, but never dip into the
        // next project or buy goods local production will cover in transit.
        const budget =
          want === "flux"
            ? Math.floor(v.flux * 0.3)
            : Math.floor(Math.min(spare(want), p[want] * (overflow ? 0.5 : 0.3)));
        const shortage =
          give === "flux" ? 3 - v.flux : Math.floor(need - (p.production[give] * o.seconds) / 3600);
        if (budget <= 0 || shortage <= 0) continue;
        const limit = Math.min(
          o.roomAtArrival ?? Infinity,
          funding || give === "flux" ? shortage : Math.ceil(shortage * 1.15),
        );
        const fair = (q: (typeof o.quotes)[number]) =>
          (q.receive * m.weights[give]) / (q.pay * m.weights[want]);
        const purchase = [...o.quotes]
          .reverse()
          .find((q) => q.pay <= budget && q.receive <= limit && fair(q) >= 0.86);
        if (!purchase) continue;
        const { receive, pay } = purchase;
        const gain = Math.min(1, receive / shortage);
        const value =
          (funding ? 103 : 82) +
          (overflow ? 10 : 0) +
          10 * gain +
          32 * (Math.min(1.5, fair(purchase)) - 1) -
          o.seconds / 300;
        purchases.push({
          activity: "Trade",
          value,
          subject: o.id,
          reason:
            "Buy " +
            receive +
            " " +
            give +
            " for " +
            pay +
            " " +
            want +
            (receive < o.giveAmount ? " · partial" : "") +
            (overflow ? " · free up storage" : "") +
            " · " +
            o.seconds +
            "s delivery",
          action: { kind: "accept", offer: o.id, seconds: o.seconds, purchase },
        });
      }
      out.push(...purchases.sort((a, b) => b.value - a.value).slice(0, 8));
      if (
        need > 150 &&
        (funding || p[surplus] > p[target] + 700) &&
        m.free > 0 &&
        !recent(v, "list", 90)
      ) {
        // Sell excess at a modest discount if the next half hour of
        // production is likely to be wasted. No artificial source of goods.
        const discount = !funding && crowded(surplus);
        const rate = (m.weights[surplus] / m.weights[target]) * (discount ? 0.9 : 1);
        const n = Math.floor(
          Math.min(
            need,
            spare(surplus) * rate,
            m.space[target],
            m.free * rate,
            p[surplus] * (discount ? 0.35 : 0.22) * rate,
          ),
        );
        const giveAmount = Math.floor(n / rate);
        if (n >= 100 && giveAmount > 0)
          out.push({
            activity: "Trade",
            value: funding ? 97 : discount ? 85 : v.style === "Trader" ? 88 : 60,
            reason: "Offer " + giveAmount + " " + surplus + " for " + n + " " + target,
            action: {
              kind: "list",
              terms: { give: surplus, giveAmount, want: target, wantAmount: n, maxSeconds: 3600 },
            },
          });
      }
    }
  }
  if (!funding && f?.destination && !recent(v, "send", 35) && !f.active.length) {
    const b = f.destination;
    const cargo = empty();
    let free = f.origin.free;
    for (const k of materials) {
      cargo[k] = Math.max(
        0,
        Math.floor(
          Math.min(
            free,
            p[k] - 0.55 * p.storageCapacity,
            0.55 * b.storage - b.stock[k] - b.inbound[k] - (b.production[k] * f.seconds) / 3600,
          ),
        ),
      );
      free -= cargo[k];
    }
    if (total(cargo) > 100)
      out.push({
        activity: "Freight",
        value: 83,
        subject: b.id,
        reason: "Supply " + b.name + " · " + describe(cargo),
        action: { kind: "send", target: b.id, cargo },
      });
  }
};

export const frontier: Propose = (v, out) => {
  const { p } = v;
  const a = v.strategy ?? assess(v);
  if (p.siege || p.incoming || a.recovering) return;
  // Keep a probe at home. A long expedition is a fallback when a pilot
  // has spare ships and no immediate need for a defense fleet.
  const tech = v.research.researched;
  if (
    !saving(v) &&
    p.home.SCANNER > 1 &&
    v.hulls.SCANNER?.meetsRequirements &&
    v.flights.filter((f) => f.expeditionSeconds).length < limitFor(tech)
  ) {
    for (const hole of v.holes ?? []) {
      const distance = Math.hypot(hole.x - p.x, hole.y - p.y);
      if (distance > v.policy.range || v.flights.some((f) => f.targetId === hole.id)) continue;
      const { condition } = weather(hole.id, v.now);
      const spare = Object.fromEntries(
        Object.entries(p.home)
          .filter(([k]) => v.hulls[k]?.meetsRequirements)
          .map(([k, n]) => [
            k,
            Math.min(Math.floor(n / 2), v.hulls[k]?.offense ? deployable(v, p, k) : n),
          ]),
      );
      const route =
        tech.includes("DEEP_MINING") && spare.SCANNER >= 4 && spare.FIGHTER >= 10
          ? routes[2]
          : tech.includes("PROSPECTING") && spare.MINER >= 3 && spare.FIGHTER >= 3
            ? routes[1]
            : routes[0];
      out.push({
        activity: "Scan",
        subject: hole.id,
        value: (condition === "Ancient" ? 64 : condition === "Unstable" ? 32 : 47) - distance / 3,
        reason: route.name + " at " + hole.name + " · " + condition,
        action: {
          kind: "fleet",
          mission: "EXPLORE",
          expeditionMode: route.id,
          target: hole.id,
          owner: null,
          siege: null,
          ships: suggest(route, spare, 0),
        },
      });
    }
  }
  for (const site of v.sites) {
    const distance = Math.hypot(site.x - p.x, site.y - p.y);
    const survey = site.kind === "SIGNAL";
    if (
      !survey &&
      a.losing &&
      v.battles.filter((b) => b.attacking && !b.won && v.now - b.at < 6 * 3600000).length >= 3
    )
      continue;
    const type = survey ? "SCANNER" : "FIGHTER";
    const available = survey ? (p.home[type] ?? 0) : deployable(v, p, type);
    if (!available || distance > v.policy.range || v.flights.some((m) => m.targetId === site.id))
      continue;
    const seconds = Math.ceil(distance / v.hulls[type].distancePerSecond);
    const arrival = (v.launchAt ?? v.now) + seconds * 1000;
    // Leave room for the scheduler tick. Dispatch also checks the actual ETA.
    if (arrival + 2000 >= site.ends) continue;
    const forecast =
      site.next && site.reinforceAt && site.reinforceAt <= arrival ? site.next : site;
    let n = 1,
      benefit = 0;
    if (survey) {
      if (!v.surveyAvailable) continue;
    } else {
      const plan = fighterPlan(forecast, available);
      if (!plan || plan.profit <= 0 || plan.losses > plan.count * 0.25) continue;
      n = plan.count;
      benefit = Math.min(22, (plan.profit * 3) / (seconds + 120));
    }
    out.push({
      activity: survey ? "Scan" : "Raid",
      subject: site.id,
      value: (survey ? 76 : a.aggressive ? 97 : 65) + benefit - seconds / 45,
      reason: (survey ? "Survey " : "Raid ") + forecast.name + " · " + seconds + "s away",
      action: {
        kind: "fleet",
        mission: survey ? "EXPLORE" : "ATTACK",
        expectedOutpost: survey ? undefined : forecast.name,
        target: site.id,
        owner: null,
        siege: null,
        ships: { [type]: n },
      },
    });
  }
};
