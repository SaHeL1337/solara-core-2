import {
  constructionQueue,
  materialize,
  mines,
  type Rules,
  type Values,
} from "../../config/balance";
import { mineFind } from "../frontier/finds";
import { productionSeconds } from "../ships/ships.config.service";
import { constructionSeconds } from "../buildings/buildings.config.service";
import { cost } from "../../config/balance/points";
import { planetProduction } from "../resources/production";
import {
  delay,
  nearlyEmpty,
  settledSlots,
  wildSlots,
  deposit,
  analyze,
  discovery,
  empty,
  equipment,
  materials,
  take,
  total,
  type Ore,
} from "../mining/rules";
import { quote } from "../trading/quote";
import { curves } from "./curves";
import { plan, visits, strategies, type Scenario } from "./scenarios";
import { expeditions } from "./expeditions";

// Separate random streams keep identical field sequences even when the number
// of discovery rolls changes between two economies.
function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
type Price = Ore & { population?: number };
const yard = "SHIPYARD",
  hub = "TRADING_HUB",
  home = "HOUSING_BLOCK",
  store = "STORAGE";
const sum = (values: Values) => Object.values(values).reduce((a, b) => a + b, 0);

export function simulate(s: Scenario, hours: number, seed: number) {
  const rules = materialize(s.preset);
  return run(s, hours, seed, rules, curves(rules));
}

export function allStyles(s: Scenario, hours: number, seed: number) {
  const rules = materialize(s.preset),
    table = curves(rules);
  const rows = [];
  for (const activity of Object.keys(visits) as Scenario["activity"][]) {
    for (const strategy of Object.keys(strategies) as Scenario["strategy"][]) {
      const result = run({ ...s, activity, strategy }, hours, seed, rules, table);
      rows.push({
        activity,
        strategy,
        milestones: result.milestones,
        last: result.history[result.history.length - 1],
      });
    }
  }
  return rows;
}

function run(
  s: Scenario,
  hours: number,
  seed: number,
  r: Rules,
  compiled: ReturnType<typeof curves>,
) {
  const { resourcesPerPoint, fluxValue } = r.rules;
  const stage = s.stage ?? 0,
    rivals = s.rivals ?? 0;
  const frontier = expeditions(r, stage, rivals, random(seed ^ 712384));
  const competition = random(seed ^ 909173);
  let contested = 0;
  const seams = random(seed ^ 726);
  const table = { ...compiled, warnings: [...compiled.warnings] },
    start = r.game.newPlayerSetup;
  const levels: Values = Object.fromEntries(
    Object.keys(r.buildings).map((k) => [k, (start.buildings as Values)[k] || 0]),
  );
  const planned = { ...levels };
  const fleet: Values = Object.fromEntries(
    Object.keys(r.ships).map((k) => [k, (start.ships as Values)[k] || 0]),
  );
  const ship = (k: string) => r.ships[k as keyof Rules["ships"]];
  const tech = (k: string) => r.tech[k as keyof Rules["tech"]];
  const policy = plan(s.strategy);
  const priorities = (
    r.rules.independentQueue
      ? ["QUEUE_1", ...policy.tech.slice(0, 2), "QUEUE_2", ...policy.tech.slice(2), "QUEUE_3"]
      : policy.tech
  ).filter((k) => !!r.tech[k]);
  const researchOrder = [...new Set([...priorities, ...Object.keys(r.tech)])].filter((k) => {
    const allowed: string[] = tech(k).classes;
    return !allowed.length || allowed.includes(s.playerClass);
  });
  const done: string[] = [];
  let queueLimit = constructionQueue(done, r).maxBuildQueue;
  const hourly = () =>
    planetProduction(
      mines.map((type) => ({ type, level: levels[type] })),
      {
        playerClass: s.playerClass,
        researchedNodes: done.map((nodeId) => ({ nodeId })),
      },
      r,
    ).production;
  let rate = hourly();
  const stock: Ore = { titanium: start.titanium, silicate: start.silicate, isotope: start.isotope };
  const mined = empty(),
    produced = empty(),
    wasted = empty(),
    spent = empty(),
    remainder = empty();
  let free = r.rules.startingCrew,
    capacity = r.rules.startingCapacity;
  const cap = () => table.buildings.STORAGE[levels.STORAGE].output;
  let flux = start.flux,
    spentFlux = 0,
    foundFlux = 0,
    traded = 0;
  const license = r.game.licensePrices[0][1];
  const schedule = visits[s.activity],
    end = hours * 3600;
  // Same local supply for both players. Survey six neighboring systems once.
  // A slot keeps its unused ore so a full cargo hold doesn't reroll rarity.
  const layout = random(seed ^ 0x18ad4e9b);
  const fields = random(seed),
    loot = random(seed ^ 0x5ca191);
  const slotsForMining = (count: number, near: boolean) =>
    Array.from({ length: count }, () => ({
      distance: near ? 5 + layout() * 13 : 20 + layout() * 30,
      ready: 0,
      field: undefined as ReturnType<typeof deposit> | undefined,
    }));
  const sites = slotsForMining(settledSlots(layout, r.game.asteroidsPerPlayer, 1 + rivals), true);
  for (let i = 0; i < 6; i++)
    sites.push(...slotsForMining(wildSlots(layout, r.rules.wildChance), false));
  sites.sort((a, b) => a.distance - b.distance);
  const log: { at: number; message: string }[] = [];
  const milestones: Values = {};
  let t = 0,
    events = 0,
    visitsMade = 0,
    study = analyze(0, 0),
    progress = 0,
    returns = 0,
    nextField = 0;
  const record = (message: string) => {
    if (log.length === 100) log.splice(60, 1);
    log.push({ at: t, message });
  };
  const reached = (name: string) => {
    milestones[name] ??= t;
  };
  const queue: { type: string; level: number; at: number }[] = [];
  let lab: { type: string; at: number } | undefined;
  let batch: { type: string; at: number; seconds: number; left: number } | undefined;
  let trip: { at: number; load: Ore; weight: number } | undefined;
  const slots: { at: number; amount: number }[] = [];
  const idle: Values = {
    offline: 0,
    titanium: 0,
    silicate: 0,
    isotope: 0,
    housing: 0,
    storage: 0,
    complete: 0,
  };
  let yardIdle = 0,
    labIdle = 0;
  function collect(k: keyof Ore, n: number) {
    const accepted = Math.min(n, Math.max(0, cap() - stock[k]));
    stock[k] += accepted;
    wasted[k] += n - accepted;
  }
  function pay(c: Price, n = 1) {
    for (const k of materials) {
      stock[k] -= c[k] * n;
      spent[k] += c[k] * n;
    }
    free -= (c.population || 0) * n;
  }
  function complete() {
    const event = frontier.settle(t);
    if (event.lost) {
      fleet.FIGHTER -= event.lost;
      free += event.lost * ship("FIGHTER").cost.population;
    }
    if (event.bonus) {
      foundFlux += event.bonus;
      flux += event.bonus;
      record("Frontier discovery · +" + event.bonus + " Flux");
    }
    if (event.returned && total(event.returned)) {
      for (const k of materials) collect(k, event.returned[k]);
      reached("First pirate loot");
      record("Pirate raid · " + total(event.returned) + " cargo returned");
    }
    let changed = false;
    while (queue.length && queue[0].at === t) {
      const { type, level } = queue.shift()!;
      levels[type] = level;
      const row = table.buildings[type][level];
      if (type === home) {
        free += row.delta;
        capacity += row.delta;
      }
      if (mines.some((m) => type === m)) changed = true;
      const find = mineFind(type, level, seams);
      if (find) {
        flux += find.flux;
        foundFlux += find.flux;
        produced[find.material] += find.amount;
        collect(find.material, find.amount);
      }
      reached("First upgrade");
      record(row.name + " " + level);
    }
    if (lab && lab.at === t) {
      done.push(lab.type);
      queueLimit = constructionQueue(done, r).maxBuildQueue;
      changed = true;
      reached("First research");
      record(tech(lab.type).name);
      lab = undefined;
    }
    if (changed) rate = hourly();
    if (batch && batch.at === t) {
      fleet[batch.type]++;
      reached("First ship built");
      if (batch.type === "COLONY_SHIP") reached("Colony Ship built");
      if (!--batch.left) {
        record(ship(batch.type).name + " batch finished");
        batch = undefined;
      } else batch.at += batch.seconds;
    }
    if (trip && trip.at === t) {
      for (const k of materials) {
        collect(k, trip.load[k]);
        mined[k] += trip.load[k];
      }
      const d = discovery(
        progress,
        total(trip.load),
        trip.weight,
        loot,
        r.rules.discoveryThreshold,
      );
      progress = d.points;
      study = analyze(study.stage, study.points, total(trip.load) * trip.weight);
      d.flux += study.flux;
      flux += d.flux;
      foundFlux += d.flux;
      returns++;
      reached("First mining return");
      record("Returned with " + total(trip.load) + " ore · +" + d.flux + " Flux");
      trip = undefined;
    }
    while (slots.length && slots[0].at <= t) slots.shift();
  }
  function check() {
    if (levels[yard]) reached("Shipyard");
    if (fleet.MINER) reached("First Miner");
    if (fleet.FIGHTER) reached("First Fighter");
    if (fleet.COLONY_SHIP) reached("First Colony Ship");
    if (fleet.COLONY_SHIP && flux >= license) reached("Expansion ready");
    if (mines.every((m) => levels[m] >= 10)) reached("All mines 10");
    if (mines.every((m) => levels[m] >= 20)) reached("All mines 20");
    if (mines.every((m) => levels[m] >= 40)) reached("All mines 40");
    if (sum(wasted)) reached("First overflow");
  }
  function dispatch() {
    if (
      trip ||
      (nextField > t && !frontier.caches.length) ||
      (!fleet.MINER && !fleet.EXCAVATOR) ||
      materials.every((k) => stock[k] >= cap())
    )
      return;
    const eq = equipment(done, s.playerClass, r);
    const hold = fleet.MINER * eq.MINER.capacity + fleet.EXCAVATOR * eq.EXCAVATOR.capacity;
    const speed = fleet.MINER * eq.MINER.rate + fleet.EXCAVATOR * eq.EXCAVATOR.rate;
    const slowest = Math.min(
      fleet.MINER ? eq.MINER.speed : Infinity,
      fleet.EXCAVATOR ? eq.EXCAVATOR.speed : Infinity,
    );
    const cache = frontier.caches.find((c) => t + Math.ceil(c.distance / slowest) < c.expires);
    const site = sites.find((s) => s.ready <= t);
    if (!site && !cache) {
      nextField = Math.min(...sites.map((s) => s.ready));
      return;
    }
    const field = cache ? undefined : (site!.field ??= deposit(fields, false, r.rules, stage));
    const source = cache?.stock ?? field!;
    const flight = Math.ceil((cache ?? site!).distance / slowest);
    const rate = cache?.salvage && done.includes("SALVAGE") ? Math.round(speed * 1.5) : speed;
    const available = total(source) - (field?.reserve ?? 0);
    const shared =
      rivals && (!cache || t + flight >= cache.privateUntil) && competition() < 1 - 0.7 ** rivals;
    if (shared) contested++;
    const share = shared ? Math.ceil(available / (1 + rivals)) : available;
    const load = take(
      source,
      Math.min(
        hold,
        share,
        cache ? Math.floor(((cache.expires - t - flight) * rate) / 60) : Infinity,
      ),
    );
    if (shared) take(source, Math.min(available - total(load), rivals * total(load)));
    const extracted = t + flight + Math.ceil((60 * total(load)) / rate);
    trip = { at: extracted + flight, load, weight: done.includes("ANALYSIS") ? 3 : 2 };
    if (site && field && nearlyEmpty(field, field)) {
      site.ready = extracted + Math.ceil(delay(field.rarity, fields, r.rules) / 1000);
      site.field = undefined;
    }
  }
  function nextShip() {
    const stage = Math.max(1, Math.min(...mines.map((m) => levels[m])));
    for (const [type, goal] of policy.fleet(stage)) {
      const c = ship(type);
      const classes: string[] | null = c.allowedClasses;
      if (
        fleet[type] >= goal ||
        levels[yard] < c.requirements.SHIPYARD ||
        (classes && !classes.includes(s.playerClass))
      )
        continue;
      if ("requiredTech" in c && c.requiredTech.some((k) => !done.includes(k))) continue;
      return { type, cost: c.cost, quantity: goal - fleet[type] };
    }
  }
  // Resource accrual is kept in units of 1/3600 until a whole unit is earned.
  // Sampling the graph must never change decisions, stocks or completion times.
  let wake = Infinity,
    reason = "complete";
  function wait(c: Price) {
    let seconds = 0,
      why = "";
    if ((c.population || 0) > free) return { seconds: Infinity, why: "housing" };
    for (const k of materials) {
      if (c[k] > cap()) return { seconds: Infinity, why: "storage" };
      const missing = c[k] - stock[k];
      if (missing <= 0) continue;
      const dt = rate[k] ? Math.ceil((missing * 3600 - remainder[k]) / rate[k]) : Infinity;
      if (dt > seconds) {
        seconds = dt;
        why = k;
      }
    }
    return { seconds, why };
  }
  function act() {
    wake = Infinity;
    reason = "complete";
    let desired = batch ? undefined : nextShip();
    const priority =
      desired &&
      (desired.type === "COLONY_SHIP" || (!fleet[desired.type] && s.strategy !== "Economic"));
    function orderShips() {
      if (!desired) return;
      const { type, cost, quantity } = desired;
      const pause = wait(cost);
      if (pause.seconds) {
        wake = Math.min(wake, t + pause.seconds);
        return;
      }
      let n = Math.min(quantity, Math.floor(free / cost.population), 50);
      for (const k of materials) if (cost[k]) n = Math.min(n, Math.floor(stock[k] / cost[k]));
      const seconds = productionSeconds(table.ships[type][levels[yard]], done.includes("ASSEMBLY"));
      pay(cost, n);
      batch = { type, at: t + seconds, seconds, left: n };
      desired = undefined;
    }
    if (priority) orderShips();
    let reserve: Price = empty();
    while (queue.length < queueLimit) {
      const goal = policy.goals.find(
        (g) =>
          planned[g.type] < g.level &&
          table.buildings[g.type][planned[g.type] + 1]?.required.every((k) => done.includes(k)),
      );
      let type = goal?.type;
      const canAdd = (k: string) =>
        planned[k] === levels[k] && !!table.buildings[k][planned[k] + 1];
      if (desired && desired.cost.population > free && canAdd(home)) type = home;
      else if (priority && desired) {
        const p = wait(desired.cost);
        if (p.why === "storage" && canAdd(store)) type = store;
        else if (p.seconds < Infinity) {
          reserve = desired.cost;
          reason = p.why;
          break;
        }
      }
      if (!type) break;
      const row = (k: string) => table.buildings[k][planned[k] + 1];
      if (row(type).cost.population > free && canAdd(home)) type = home;
      if (wait(row(type).cost).why === "storage" && canAdd(store)) type = store;
      const c = row(type);
      const pause = wait(c.cost);
      if (pause.seconds) {
        reserve = c.cost;
        wake = Math.min(wake, t + pause.seconds);
        reason = pause.why;
        break;
      }
      pay(c.cost);
      const seconds = constructionSeconds(
        c.seconds,
        planned.GOVERNMENT_BUILDING,
        r,
        done.includes("INDUSTRIAL"),
      );
      const at = (queue[queue.length - 1]?.at ?? t) + seconds;
      queue.push({ type, level: ++planned[type], at });
    }
    if (!priority) orderShips();
    const keep =
      fleet.COLONY_SHIP || s.strategy === "Expansionist" || batch?.type === "COLONY_SHIP"
        ? license
        : 0;
    const next = researchOrder.find(
      (k) =>
        !done.includes(k) &&
        k !== lab?.type &&
        tech(k).requirements.every((id) => done.includes(id)),
    );
    if (levels[hub] && next && flux < tech(next).costFlux + keep) {
      const offer = empty(),
        cfg = r.game.trading;
      for (const k of materials) offer[k] = Math.max(0, stock[k] - reserve[k]);
      const { maxFlux, availableCapacity } = quote(
        [{ type: hub, level: levels[hub] }],
        offer,
        slots.reduce((n, x) => n + x.amount, 0),
        cfg,
      );
      const amount = Math.min(maxFlux, tech(next).costFlux + keep - flux);
      if (amount) {
        pay(cfg.fluxBaseRatio, amount);
        flux += amount;
        traded += amount;
        slots.push({ at: t + cfg.tradeDurationSeconds, amount });
        reached("First exchange");
      }
      if (availableCapacity > amount && flux < tech(next).costFlux + keep) {
        const one = empty();
        for (const k of materials) one[k] = reserve[k] + cfg.fluxBaseRatio[k];
        wake = Math.min(wake, t + wait(one).seconds);
      }
    }
    check();
    if (!lab && next && flux >= tech(next).costFlux + keep) {
      const node = tech(next);
      flux -= node.costFlux;
      spentFlux += node.costFlux;
      lab = { type: next, at: t + node.buildTimeInSeconds };
    }
    frontier.launch(t, fleet, done.includes("PROSPECTING"));
    dispatch();
  }
  function sample() {
    const buildings = Math.floor(
      Object.keys(levels).reduce((a, k) => a + table.buildings[k][levels[k]].cumulative, 0) /
        resourcesPerPoint,
    );
    const units = Math.floor(
      Object.keys(fleet).reduce((a, k) => a + cost(ship(k).cost) * fleet[k], 0) / resourcesPerPoint,
    );
    const research = Math.floor(
      done.reduce((a, k) => a + tech(k).costFlux * fluxValue, 0) / resourcesPerPoint,
    );
    const strength = (stat: "offense" | "defVsFighter" | "defVsBattleship") =>
      Object.keys(fleet).reduce((a, k) => a + fleet[k] * ship(k)[stat], 0);
    return {
      t,
      ...stock,
      hourly: total(rate),
      titaniumRate: rate.titanium,
      silicateRate: rate.silicate,
      isotopeRate: rate.isotope,
      ...levels,
      levels: sum(levels),
      capacity,
      free,
      ships: sum(fleet),
      offense: strength("offense"),
      defVsFighter: strength("defVsFighter"),
      defVsBattleship: strength("defVsBattleship"),
      flux,
      earned: foundFlux + traded,
      spentFlux,
      mined: total(mined),
      raided: total(frontier.cargo),
      scans: frontier.stats.decoded,
      wasted: total(wasted),
      points: buildings + units + research,
      buildings,
      units,
      research,
      idle: sum(idle),
      storage: cap(),
    };
  }
  const history: ReturnType<typeof sample>[] = [];
  const samples = [
    ...new Set([
      ...Array.from({ length: 121 }, (_, i) => Math.round((i * end) / 120)),
      300,
      900,
      3600,
      21600,
      86400,
      259200,
      604800,
      2592000,
    ]),
  ]
    .filter((x) => x <= end)
    .sort((a, b) => a - b);
  let nextVisit = 0,
    onlineUntil = 0,
    decision = 0;
  while (true) {
    if (++events > 300000)
      throw new Error("Too many decisions. Shorten this run or increase cooldowns.");
    if (t === decision) {
      complete();
      check();
      if (t === nextVisit) {
        visitsMade++;
        const day = Math.floor(visitsMade / schedule);
        nextVisit = schedule
          ? day * 86400 + Math.round(((visitsMade % schedule) * 57600) / schedule)
          : Infinity;
        onlineUntil = schedule ? t + (t === 0 ? 600 : 300) : Infinity;
      }
      if (t < onlineUntil) act();
      else {
        reason = "offline";
        wake = Infinity;
      }
      decision = Math.min(
        frontier.next(t),
        nextVisit,
        onlineUntil > t ? onlineUntil : Infinity,
        queue[0]?.at ?? Infinity,
        batch?.at ?? Infinity,
        lab?.at ?? Infinity,
        trip?.at ?? Infinity,
        slots[0]?.at ?? Infinity,
        nextField > t ? nextField : Infinity,
        wake,
      );
      if (decision <= t) throw new Error("Invalid event interval.");
    }
    if (samples[0] === t) {
      history.push(sample());
      samples.shift();
    }
    if (t === end) break;
    const until = Math.min(decision, samples[0]),
      dt = until - t;
    if (!queue.length) idle[reason] += dt;
    if (!batch) yardIdle += dt;
    if (!lab) labIdle += dt;
    for (const k of materials) {
      const amount = remainder[k] + dt * rate[k];
      const n = Math.floor(amount / 3600);
      if (!("First overflow" in milestones) && n > cap() - stock[k] && rate[k])
        milestones["First overflow"] =
          t + Math.ceil(((Math.max(0, cap() - stock[k]) + 1) * 3600 - remainder[k]) / rate[k]);
      remainder[k] = amount % 3600;
      produced[k] += n;
      collect(k, n);
    }
    t = until;
  }
  if (!milestones["First upgrade"] && sum(idle) === end)
    table.warnings.push("The construction queue stayed empty for this entire run.");
  return {
    history,
    milestones,
    log,
    events,
    visitsMade,
    returns,
    produced,
    raided: frontier.cargo,
    encounters: { ...frontier.stats, contested },
    mined,
    wasted,
    spent,
    foundFlux,
    traded,
    idle,
    yardIdle,
    labIdle,
    fleet,
    done,
    table,
  };
}
