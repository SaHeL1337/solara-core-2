import type { Rules, Values } from "../../config/balance";
import { followUp, spawn, surveyFind } from "../frontier/encounters";
import { fighterPlan, guards, outpost, pirates, raidReturn, type Tier } from "../frontier/pirates";
import { resolveBattle } from "../combat/engine";
import { empty, materials, total, type Ore } from "../mining/rules";

// A single fighter wing and a single scanner use real travel and combat rules.
// Other commanders are a seeded chance of arriving first, not simulated accounts.
export function expeditions(r: Rules, stage: number, rivals: number, random: () => number) {
  const spec = (k: string) => r.ships[k as keyof Rules["ships"]];
  type Slot = "starter" | "regional" | "local";
  type Site = {
    tier: Tier;
    distance: number;
    expires: number;
    rise?: { at: number; tier: Tier };
    privateUntil: number;
    slot?: number;
    lead: boolean;
  };
  const slots: Slot[] = ["starter", "regional", ...Array<Slot>(Math.min(rivals, 2)).fill("local")];
  const ready = slots.map(() => 0);
  const camps: Site[] = [];
  const caches: {
    stock: Ore;
    distance: number;
    expires: number;
    privateUntil: number;
    salvage: boolean;
  }[] = [];
  const stats = {
    raids: 0,
    wins: 0,
    losses: 0,
    scans: 0,
    decoded: 0,
    leads: 0,
    flux: 0,
    misses: 0,
  };
  const cargo = empty();
  let signal = 0,
    scanner = 0,
    wing = 0,
    lead = 0;
  let scanAt = Infinity,
    raidAt = Infinity,
    homeAt = Infinity;
  let haul = empty(),
    scanDistance = 0;
  let order: { target: Site; tier: Tier; count: number; flight: number } | undefined;
  const race = (seconds: number) => random() < 1 - Math.exp((-seconds * rivals) / 2700);
  const distance = () => Math.round(7 + random() * 8);
  function reveal(
    t: number,
    find: ReturnType<typeof followUp> | Exclude<ReturnType<typeof surveyFind>, { kind: "flux" }>,
    isLead: boolean,
    back = 0,
  ) {
    const privateUntil = isLead
      ? t + 480 + (find.kind === "raid" ? Math.min(900, back) : 0)
      : t +
        600 +
        Math.ceil(
          scanDistance / spec(find.kind === "raid" ? "FIGHTER" : "MINER").distancePerSecond,
        );
    const expires = (isLead ? t : privateUntil) + 2700;
    const pos = { expires, privateUntil, distance: isLead ? distance() : scanDistance };
    if (find.kind === "raid") camps.push({ ...pos, lead: isLead, tier: find.tier });
    else caches.push({ ...pos, stock: find.stock, salvage: find.kind === "WRECK" });
  }
  function roll(t: number) {
    for (let i = camps.length - 1; i >= 0; i--) if (camps[i].expires <= t) camps.splice(i, 1);
    for (let i = caches.length - 1; i >= 0; i--)
      if (caches[i].expires <= t || !total(caches[i].stock)) caches.splice(i, 1);
    slots.forEach((slot, i) => {
      if (ready[i] > t) return;
      const { tier, seconds, rise } = spawn(stage, slot, random);
      ready[i] = t + seconds;
      camps.push({
        tier,
        slot: i,
        distance: distance(),
        expires: t + seconds,
        privateUntil: 0,
        lead: false,
        rise: rise && { tier: rise.tier, at: t + rise.seconds },
      });
    });
  }
  function launch(t: number, fleet: Values, known: boolean) {
    roll(t);
    if (known && fleet.SCANNER && scanner <= t && signal <= t) {
      scanDistance = distance();
      const flight = Math.ceil(scanDistance / spec("SCANNER").distancePerSecond);
      scanAt = t + flight;
      scanner = scanAt + flight;
      signal = t + 2100 + Math.round(random() * 1500);
      stats.scans++;
    }
    if (!fleet.FIGHTER || wing > t) return;
    let best = 0;
    for (const target of camps) {
      const flight = Math.ceil(target.distance / spec("FIGHTER").distancePerSecond);
      if (t + flight >= target.expires) continue;
      const tier = target.rise && target.rise.at <= t + flight ? target.rise.tier : target.tier;
      const plan = fighterPlan(pirates[tier], fleet.FIGHTER, spec);
      if (!plan || plan.profit / flight <= best) continue;
      order = { target, tier, count: plan.count, flight };
      best = plan.profit / flight;
    }
    if (order) {
      stats.raids++;
      raidAt = t + order.flight;
      wing = raidAt + order.flight;
    }
  }
  function settle(t: number) {
    let bonus = 0,
      lost = 0;
    let returned: Ore | undefined;
    if (homeAt === t) {
      returned = haul;
      for (const k of materials) cargo[k] += haul[k];
      homeAt = Infinity;
    }
    if (scanAt === t) {
      scanAt = Infinity;
      const flight = scanner - t;
      if (t >= signal || race(flight)) stats.misses++;
      else {
        stats.decoded++;
        const find = surveyFind(stage, random);
        bonus += find.flux ?? 0;
        if (find.sample) {
          returned ??= empty();
          for (const k of materials) {
            returned[k] += find.sample[k];
            cargo[k] += find.sample[k];
          }
        }
        if (find.kind !== "flux") {
          reveal(t, find, false);
          signal =
            t +
            3300 +
            Math.ceil(
              scanDistance / spec(find.kind === "raid" ? "FIGHTER" : "MINER").distancePerSecond,
            );
        }
      }
    }
    if (raidAt === t && order) {
      const { target, tier, count, flight } = order;
      order = undefined;
      raidAt = Infinity;
      homeAt = wing;
      haul = empty();
      camps.splice(camps.indexOf(target), 1);
      if (target.slot !== undefined) ready[target.slot] = t + pirates[tier].respawn * 60;
      if (race(Math.min(flight, Math.max(0, t - target.privateUntil)))) stats.misses++;
      else {
        const site = outpost(tier),
          friendly = [{ type: "FIGHTER", count }],
          enemies = guards(site);
        const battle = resolveBattle(friendly, enemies, 0, spec);
        lost = count - battle.attackerSurvivors[0];
        stats.losses += lost;
        haul = raidReturn(site, friendly, enemies, battle, spec).cargo;
        if (battle.attackerWon) {
          stats.wins++;
          if (random() < pirates[tier].chance / 100) bonus++;
          if (!target.lead && lead <= t && random() < 0.4) {
            stats.leads++;
            lead = t + 2700;
            reveal(t, followUp(stage, random()), true, flight);
          }
        }
      }
    }
    stats.flux += bonus;
    return { bonus, lost, returned };
  }
  function next(t: number) {
    return Math.min(
      raidAt,
      homeAt,
      scanAt,
      signal > t ? signal : Infinity,
      ...ready.map((at) => (at > t ? at : Infinity)),
    );
  }
  return { launch, settle, stats, cargo, caches, next };
}
