import { resolveBattle } from "../combat/engine";
import { guards } from "../frontier/sites";
import { mines, trading } from "../../config/balance";
import { materials, equipment, total, empty } from "../mining/rules";
import { isGood } from "../market/rules";
import type { View } from "./observe";
import type { Choice } from "./rules";

export type Propose = (view: View, choices: Choice[], notes: string[]) => void;
const level = (v: View, k: string) => (v.builds[k]?.targetLevel ?? 1) - 1;
const count = (v: View, k: string) =>
  (v.p.home[k] || 0) + (v.p.away[k] || 0) + (v.p.pending[k] || 0);
const stage = (v: View) => Math.min(...mines.map((k) => level(v, k)));
const developing = (v: View) => {
  const young = v.rows.filter((q) => mines.some((m) => (q.buildings[m] || 0) < 4)).length;
  const stretched = young >= (v.style === "Pioneer" ? 3 : 1);
  return stage(v) >= (v.style === "Pioneer" ? 7 : 10) && !stretched && !v.alerts.sieges.length;
};
const colony = (v: View) => developing(v) && count(v, "COLONY_SHIP") === 0 && v.license.free > 0;
const roomNeeded = (v: View) =>
  materials.some((k) => (v.hulls.COLONY_SHIP?.cost[k] ?? 0) > v.p.storageCapacity);
const saving = (v: View) =>
  colony(v) &&
  !roomNeeded(v) &&
  v.hulls.COLONY_SHIP?.meetsRequirements &&
  count(v, "FIGHTER") >= 10;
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
  const threatened =
    p.siege ||
    p.incoming > 0 ||
    v.battles.some((b) => !b.attacking && !b.won && b.x === p.x && b.y === p.y);
  const storage =
    (colony(v) && roomNeeded(v)) ||
    mines.some((k) => materials.some((m) => builds[k]?.cost[m] > p.storageCapacity));
  const targets: Record<string, number> = {
    SHIPYARD:
      s >= 2 || (s >= 1 && ["Miner", "Raider"].includes(style))
        ? Math.min(6, 1 + Math.floor(s / 3))
        : 0,
    STORAGE: storage || p.storage >= 83 ? level(v, "STORAGE") + 1 : Math.floor(s / 4),
    HOUSING_BLOCK: p.population < 75 ? level(v, "HOUSING_BLOCK") + 1 : 0,
    GOVERNMENT_BUILDING: Math.floor(s / 3),
    TRADING_HUB: s >= (style === "Trader" ? 1 : 3) ? 1 + Math.floor(s / 6) : 0,
    PLANETARY_DEFENSE:
      s >= 3 ? Math.floor(s / (style === "Defender" ? 2 : 5)) + (threatened ? 2 : 0) : 0,
    SHIELD_GENERATOR: Math.floor(s / 10),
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
        (style === "Builder" ? 5 : 0);
      reason = "Increase " + materials[i] + " production";
    } else if (n <= targets[type]) {
      value =
        type === "SHIPYARD" && n === 1
          ? 113
          : (type === "STORAGE" && storage) || type === "HOUSING_BLOCK"
            ? 111
            : type === "PLANETARY_DEFENSE" && threatened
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
    if (saving(v) && !threatened && type !== "HOUSING_BLOCK") continue;
    out.push({
      activity: "Build",
      action: { kind: "upgrade", type, level: n },
      value,
      reason: b.name + " " + n + " · " + reason + " · " + describe(c),
    });
  }
  if (!out.some((c) => c.activity === "Build"))
    notes.push(
      saving(v) ? "Saving local materials for a Colony Ship" : "No affordable priority upgrade",
    );
};

export const train: Propose = (v, out) => {
  const { style, p } = v,
    s = stage(v);
  if (p.siege || p.yard || s < 1) return;
  const raider = style === "Raider",
    miner = style === "Miner";
  const goals: Record<string, number> = {
    MINER: Math.min(100, s * (miner ? 6 : 2)),
    SCANNER: s >= 3 ? Math.min(25, s + (raider ? 4 : 1)) : 0,
    FIGHTER: s >= 2 ? Math.ceil(s * (raider ? 5 : style === "Pioneer" ? 3 : 2)) : 0,
    SENTINEL: s >= 4 ? Math.ceil(s * (style === "Defender" ? 2 : 0.5)) : 0,
    COLONY_SHIP: colony(v) && count(v, "FIGHTER") >= 10 ? 1 : 0,
    EXCAVATOR: Math.floor(s / 2),
  };
  for (const [type, h] of Object.entries(v.hulls)) {
    if (!h.meetsRequirements) continue;
    const owned = count(v, type);
    const desired = goals[type] ?? (h.offense > 0 ? Math.floor(s / 3) : 0);
    if (owned >= desired || (saving(v) && type !== "COLONY_SHIP" && !p.incoming)) continue;
    const capacity = Math.min(
      ...[...materials, "population" as const].map((k) =>
        h.cost[k] ? Math.floor(p[k] / h.cost[k]!) : Infinity,
      ),
    );
    const quantity = Math.min(desired - owned, capacity, Math.max(1, Math.ceil(s * 0.85)));
    if (!quantity) continue;
    const value =
      type === "COLONY_SHIP"
        ? 124
        : type === "MINER" && !owned
          ? 113
          : type === "SCANNER" && owned < 3
            ? 90
            : p.incoming && h.offense
              ? 103
              : 56 +
                (1 - owned / desired) * 26 +
                ((miner && type === "MINER") || (raider && h.offense) ? 8 : 0);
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
                ["PROSPECTING", "CARGO_RACKS", "EXCAVATION", "COMPRESSION", "ANALYSIS", "DEEP_MINING"].includes(type)
              ? 98
              : type.startsWith("QUEUE")
                ? 87
                : 83;
      out.push({
        activity: "Research",
        value,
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
      arrival = v.now + travel * 1000;
    if ((f.expiresAt && +f.expiresAt <= arrival) || (f.depletion && f.depletion <= arrival))
      continue;
    const remaining =
      f.available -
      f.demand.reduce(
        (n, d) => n + Math.min(d.room, (Math.max(0, arrival - d.start) * d.rate) / 60000),
        0,
      );
    const space = materials.reduce(
      (n, k) =>
        n +
        (Math.max(0, p.storageCapacity - p[k] - (p.marketRoom[k] ?? 0)) * f.stock[k]) /
          Math.max(1, total(f.stock)),
      0,
    );
    const qty = Math.min(available, Math.ceil(remaining / capacity), Math.floor(space / capacity));
    if (qty <= 0) continue;
    const expected = Math.round(
      Math.min(qty * capacity, (remaining * qty * rate) / (qty * rate + f.rate)),
    );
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
      Math.min(15, expected / 100) -
      travel / 45 -
      25 * (1 - expected / (qty * capacity));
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
        "s away",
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
  if (p.siege || stage(v) < 2 || saving(v)) return;
  // Reserve the next mine and a small batch of the preferred hull before
  // offering stock. Credit fifteen minutes of local and inbound supplies.
  const next = [...mines].sort((a, b) => level(v, a) - level(v, b))[0];
  const hull = v.hulls[v.style === "Miner" ? "MINER" : "FIGHTER"];
  const spare = (k: (typeof materials)[number]) =>
    p[k] +
    p.production[k] / 4 +
    (f?.origin.inbound[k] ?? 0) -
    (v.builds[next]?.cost[k] ?? 0) -
    (hull?.meetsRequirements ? hull.cost[k] * 3 : 0);
  const target = [...materials].sort((a, b) => spare(a) - spare(b))[0];
  const surplus = [...materials].sort((a, b) => spare(b) - spare(a))[0];
  if (spare(surplus) <= 0 || target === surplus) return;
  const goal = Math.min(
    p.storageCapacity * 0.55,
    Math.max(1400, p[surplus] * 0.53, p[target] - spare(target)),
  );
  const need = Math.floor(
    goal - p[target] - (f?.origin.inbound[target] ?? 0) - (p.marketRoom[target] ?? 0),
  );
  if (m) {
    const open = m.mine.find((o) => o.phase === "OPEN");
    if (
      open &&
      isGood(open.receive) &&
      open.receive !== "flux" &&
      p[open.receive] > goal &&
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
      for (const o of m.offers.slice(0, 16)) {
        if (
          !isGood(o.want) ||
          !isGood(o.give) ||
          o.blocked ||
          o.wantAmount > (o.want === "flux" ? v.flux : p[o.want]) * 0.3 ||
          o.giveAmount * m.weights[o.give] < o.wantAmount * m.weights[o.want] * 0.86
        )
          continue;
        if (
          o.give === "flux"
            ? v.flux >= 3 || o.giveAmount > 3
            : o.give !== target || o.giveAmount > need * 1.25
        )
          continue;
        if (o.want !== "flux" && (o.want !== surplus || o.wantAmount > spare(surplus))) continue;
        if (o.give !== "flux" && (p.production[target] * o.seconds) / 3600 >= need) continue;
        out.push({
          activity: "Trade",
          value: 87 - o.seconds / 300,
          subject: o.id,
          reason:
            "Buy " +
            o.giveAmount +
            " " +
            o.give +
            " for " +
            o.wantAmount +
            " " +
            o.want +
            " · " +
            o.seconds +
            "s delivery",
          action: { kind: "accept", offer: o.id, seconds: o.seconds },
        });
      }
      if (need > 150 && p[surplus] > p[target] + 700 && m.free > 0 && !recent(v, "list", 90)) {
        const n = Math.floor(
          Math.min(
            need,
            (spare(surplus) * m.weights[surplus]) / m.weights[target],
            m.space[target],
            (m.free * m.weights[surplus]) / m.weights[target],
            (p[surplus] * 0.22 * m.weights[surplus]) / m.weights[target],
          ),
        );
        const giveAmount = Math.floor((n * m.weights[target]) / m.weights[surplus]);
        if (n >= 100 && giveAmount > 0)
          out.push({
            activity: "Trade",
            value: v.style === "Trader" ? 88 : 60,
            reason: "Offer " + giveAmount + " " + surplus + " for " + n + " " + target,
            action: {
              kind: "list",
              terms: { give: surplus, giveAmount, want: target, wantAmount: n, maxSeconds: 3600 },
            },
          });
      }
    }
  }
  if (f?.destination && !recent(v, "send", 35) && !f.active.length) {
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
  if (p.siege || p.incoming || saving(v)) return;
  for (const site of v.sites) {
    const distance = Math.hypot(site.x - p.x, site.y - p.y);
    const survey = site.kind === "SIGNAL";
    const type = survey ? "SCANNER" : "FIGHTER";
    const available = p.home[type] ?? 0;
    if (!available || distance > v.policy.range || v.flights.some((m) => m.targetId === site.id))
      continue;
    const seconds = Math.ceil(distance / v.hulls[type].distancePerSecond);
    if (v.now + seconds * 1000 >= site.ends) continue;
    let n = 1;
    if (survey) {
      if (!v.research.researched.includes("PROSPECTING")) continue;
    } else {
      n = Math.min(available, site.sentinels ? 12 : 4);
      const battle = resolveBattle([{ type, count: n }], guards(site), 0);
      if (!battle.attackerWon || battle.attackerSurvivors[0] < n * 0.75) continue;
    }
    out.push({
      activity: survey ? "Scan" : "Raid",
      subject: site.id,
      value: (survey ? 76 : v.style === "Raider" ? 97 : 65) - seconds / 45,
      reason: (survey ? "Survey " : "Raid ") + site.name + " · " + seconds + "s away",
      action: {
        kind: "fleet",
        mission: survey ? "EXPLORE" : "ATTACK",
        target: site.id,
        owner: null,
        siege: null,
        ships: { [type]: n },
      },
    });
  }
};
