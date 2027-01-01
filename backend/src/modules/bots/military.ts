import { occupationAt } from "../conquest/progress";
import { resolveBattle } from "../combat/engine";
import { flight } from "../empire/operations";
import { total } from "../mining/rules";
import { profileKey } from "../users/names";
import type { Propose } from "./economy";
import type { View } from "./observe";
import { assess, deployable } from "./strategy";
import { random } from "./rules";
import { estimateConquest, estimateRaid, formations, garrison, units } from "./tactics";

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
function available(v: View, p: View["p"], relief = false) {
  return Object.fromEntries(
    Object.keys(p.home).flatMap((type) => {
      const n = deployable(v, p, type, relief);
      return n && v.hulls[type]?.offense > 0 ? [[type, n]] : [];
    }),
  ) as Record<string, number>;
}
const power = (v: View, ships: Record<string, number>) =>
  Object.entries(ships).reduce((n, [k, q]) => n + v.hulls[k].offense * q, 0);
const onWay = (v: View, target: string) =>
  v.flights.some((f) => f.targetId === target && f.status !== "RETURNING");
export const explore: Propose = (v, out, notes) => {
  const { p, now, style } = v;
  const ships = available(v, p);
  const a = v.strategy ?? assess(v);
  const raider = a.aggressive,
    pioneer = style === "Pioneer";
  const colony = p.home.COLONY_SHIP > 0 && v.license.free > 0;
  const attacks = v.flights.filter(
    (f) => ["CONQUER", "ATTACK"].includes(f.missionType) && f.status !== "RETURNING",
  );
  const scanning = v.flights.filter(
    (f) => f.missionType === "SCAN" && f.status !== "RETURNING",
  ).length;
  const probes = p.home.SCANNER || 0;
  const wings = formations(ships);
  const contacts = (v.memory.contacts ?? []).filter((c) => now - c.at < 6 * 3600000);
  const losses = v.battles.filter((b) => b.attacking && !b.won && now - b.at < 6 * 3600000);
  const last = v.memory.recent ?? [];
  if (p.siege || p.incoming || a.recovering || losses.length >= 3) {
    notes.push("Preserve forces until the threat or losing streak passes");
    return;
  }
  for (const w of v.worlds) {
    const d = distance(p, w);
    if (w.protected || w.siege || d > v.policy.range || onWay(v, w.id)) continue;
    const r = w.report,
      neutral = w.owner === "SYSTEM";
    const key = neutral ? "" : profileKey(w.owner);
    const enemy = v.rivals.find((e) => e.key === key && e.pressure >= 5);
    const history = contacts.filter((q) => q.key === key);
    const strikes = history.filter((q) => !q.scan);
    if (strikes.length >= 2 || strikes.some((q) => now - q.at < 3600000)) continue;
    const interested = !!enemy || (!neutral && (a.grade >= 2 || raider));
    const priority = enemy
      ? 24 + Math.min(12, enemy.runs * 4) + (enemy.origin === w.id ? 8 : 0)
      : interested
        ? 12
        : 0;
    const recent = v.battles.filter((b) => b.attacking && b.x === w.x && b.y === w.y);
    const failed = losses.filter((b) => b.x === w.x && b.y === w.y);
    if (failed.length > 1 || recent.some((b) => now - b.at < 3600000)) continue;
    const label = w.name + " [" + w.x + ", " + w.y + "]";
    const bias = random(v.id + w.id)() * 12;
    if (
      !r?.ships ||
      !r.fleetAt ||
      r.fleetAt > now ||
      now - r.fleetAt > (neutral ? 360 : interested ? 60 : 50) * 60000 ||
      (!neutral && (!r.buildingsAt || r.buildingsAt > now || now - r.buildingsAt > 90 * 60000)) ||
      (enemy && r.fleetAt < enemy.at) ||
      (interested && !r.awayKnown && now - r.at >= 35 * 60000) ||
      recent.some((b) => b.at >= r.fleetAt)
    ) {
      if (probes < 2 || scanning >= (raider ? 2 : 1) || (r && now - r.at < 35 * 60000)) continue;
      const scans = history.filter((q) => q.scan);
      if (scans.length >= 2 || scans.some((q) => now - q.at < 35 * 60000)) continue;
      if (last.filter((m) => m.key === "SCAN/" + w.id && now - m.at < 6 * 3600000).length >= 2)
        continue;
      const count = Math.min(probes, Math.max(neutral ? 4 : interested ? 10 : 6, r?.retry || 0));
      const mode = count < 5 || interested || r?.failed || (r && !r.ships) ? "DEEP" : "STANDARD";
      out.push({
        activity: "Scan",
        subject: w.id,
        value:
          52 +
          priority +
          (raider ? 15 : 0) +
          (colony ? 14 : 0) +
          bias -
          d * 0.55 +
          (neutral && !raider ? 5 : 0) +
          (!neutral && d <= 25 && a.grade >= 2 ? 13 : 0),
        reason:
          (enemy
            ? "Scout " +
              enemy.name +
              " after " +
              enemy.runs +
              (enemy.runs === 1 ? " attack · " : " attacks · ")
            : "Survey ") +
          label +
          " · " +
          count +
          " probes · " +
          mode.toLowerCase() +
          (r ? " · incomplete or dated report" : " · unknown defenses"),
        action: {
          kind: "fleet",
          mission: "SCAN",
          mode,
          ships: { SCANNER: count },
          target: w.id,
          owner: w.owner,
          siege: null,
        },
      });
      continue;
    }
    // A pirate run shouldn't consume a short window against a rival. Count
    // its deployed ships against the home reserve as usual.
    if (
      attacks.some((f) => !interested || !!f.targetOwner || f.missionType === "CONQUER") ||
      (failed.length && now - failed[0].at < 3 * 3600000)
    )
      continue;
    const risk =
      (raider ? 1.12 : 1.55) +
      losses.length * 0.35 +
      (a.losing || a.danger ? 0.45 : 0) +
      (!neutral && !r.awayKnown ? 0.5 : 0);
    const launch = v.launchAt ?? now;
    const defense = neutral ? 0 : r.defense;
    const intel = Math.ceil((now - r.fleetAt) / 60000) + "m report · defense " + defense;
    if (colony && (neutral || raider || (pioneer && bias > 8))) {
      // A clear neutral world needs only a Colony Ship. A defended world
      // must still be won, and an occupied one must survive the volleys.
      const options = neutral ? [{}, ...wings] : wings;
      const settlements = options.flatMap((escorts) => {
        const fleet = { ...escorts, COLONY_SHIP: 1 };
        const at = launch + flight(p, w, fleet) * 1000;
        const defenders = garrison(r, at);
        const plan = estimateConquest(escorts, defenders, defense, neutral, w.lastStand, at);
        if (!plan || plan.ratio < risk) return [];
        return [{ ...plan, fleet }];
      });
      const best = settlements.sort((a, b) => a.minutes - b.minutes || b.ratio - a.ratio)[0];
      if (best)
        out.push({
          activity: "Expand",
          subject: w.id,
          value: 99 + bias - d * 0.45 + (neutral && !raider ? 10 : 0),
          reason:
            (neutral ? "Settle " : "Besiege ") +
            label +
            " · " +
            intel +
            (best.nightDefense ? " · night defense +100%" : "") +
            (best.strength
              ? " · " + best.strength + " surviving strength · ~" + best.minutes + "m"
              : " · unopposed"),
          action: {
            kind: "fleet",
            mission: "CONQUER",
            target: w.id,
            owner: w.owner,
            siege: null,
            ships: best.fleet,
            expectedNight: best.nightDefense,
          },
        });
      else notes.push(label + " · unlikely to win and sustain occupation");
    }
    const stock = r.resources;
    if (
      !stock ||
      !r.stockAt ||
      r.stockAt > now ||
      now - r.stockAt > 90 * 60000 ||
      total(stock) < 350 ||
      !Object.keys(ships).length ||
      recent.length >= 2
    )
      continue;
    const raids = wings.map((group) => [{ originId: p.id, ships: group }]);
    if (interested && ships.FIGHTER >= 4) {
      // Full speed can beat a returning fleet even when a mixed wing cannot.
      for (const share of [0.35, 0.65, 1])
        raids.push([{ originId: p.id, ships: { FIGHTER: Math.floor(ships.FIGHTER * share) } }]);
    }
    // Keep the search bounded and leave recovering colonies alone.
    if ((raider || (interested && a.grade >= 2)) && v.research.researched.includes("LOGISTICS")) {
      const nearby = v.rows
        .filter(
          (q) =>
            q.id !== p.id &&
            !q.siege &&
            !q.incoming &&
            distance(q, w) <= v.policy.range &&
            !v.battles.some(
              (b) =>
                !b.attacking && !b.won && b.x === q.x && b.y === q.y && now - b.at < 6 * 3600000,
            ),
        )
        .sort((a, b) => distance(a, w) - distance(b, w));
      const waves = [{ originId: p.id, ships }];
      for (const q of nearby) {
        const extra = available(v, q);
        if (!power(v, extra)) continue;
        waves.push({ originId: q.id, ships: extra });
        raids.push([...waves]);
        if (waves.length === 3) break;
      }
    }
    const raid = raids
      .flatMap((waves) => {
        const seconds = Math.max(
          ...waves.map((wave) =>
            flight(
              v.rows.find((q) => q.id === wave.originId)!,
              w,
              wave.ships,
            ),
          ),
        );
        const arrival = launch + seconds * 1000;
        const defenders = garrison(r, arrival);
        const opening = r.returning.some(
          (f) => f.at > arrival && f.ships.some((s) => s.count > 0 && v.hulls[s.type]?.offense > 0),
        );
        const estimate = estimateRaid(waves, defenders, defense, stock, r.shield, arrival, neutral);
        // A high ratio alone cannot pay for lost ships, especially when
        // civilian cargo is shielded. Preserve the more cautious styles.
        const gain = estimate.loot - estimate.cost * (a.losing ? 1.8 : raider ? 1 : 1.25);
        if (estimate.margin < risk || estimate.loot < 350 || gain <= 0) return [];
        return [
          {
            ...estimate,
            waves,
            opening,
            value: gain / (seconds + 120) / (1 + (waves.length - 1) * 0.4),
          },
        ];
      })
      .sort((a, b) => b.value - a.value)[0];
    if (!raid) {
      notes.push(label + " · too little recoverable loot for the risk");
      continue;
    }
    const { waves } = raid;
    out.push({
      activity: "Raid",
      subject: w.id,
      value:
        53 +
        priority +
        (raid.opening ? 18 : 0) +
        (raider ? 24 : 0) +
        bias -
        d * 0.52 +
        Math.min(20, raid.value * 3) -
        recent.length * 15,
      reason:
        (enemy ? "Counterraid " + enemy.name + " · " : "Raid ") +
        label +
        (raid.opening ? " · before warships return" : "") +
        " · " +
        intel +
        " · shield " +
        r.shield +
        (raid.nightDefense ? " · night defense +100%" : "") +
        (waves.length > 1 ? " · " + waves.length + " waves" : "") +
        " · ~" +
        raid.loot +
        " loot · ~" +
        raid.losses +
        " lost",
      action: {
        kind: "fleet",
        mission: "ATTACK",
        target: w.id,
        owner: w.owner,
        siege: null,
        ships: waves[0].ships,
        expectedNight: raid.nightDefense,
        waves: waves.length > 1 ? waves : undefined,
        sync: waves.length > 1,
      },
    });
  }
};
export const respond: Propose = (v, out) => {
  const { p, alerts } = v;
  const ships = available(v, p, true);
  const strength = power(v, ships);
  for (const s of alerts.operations) {
    if (!s.ownerId || !s.failing || s.initiatorId !== v.id) continue;
    const target = s.spaceObjectId;
    if (v.flights.some((f) => f.targetId === target && f.status === "EN_ROUTE")) continue;
    const known = v.occupations.get(s.id);
    if (!known) continue;
    const canSave = (q: View["p"]) => {
      if (q.incoming || q.siege) return false;
      const wing = available(v, q);
      if (!power(v, wing)) return false;
      const uponArrival = occupationAt(s, known, v.now + flight(q, s, wing) * 1000);
      return uponArrival && !uponArrival.forecast([...uponArrival.ships, ...units(wing)]).failing;
    };
    if (canSave(p))
      out.push({
        activity: "Expand",
        value: 117,
        subject: target,
        reason: "Reinforce a faltering siege · " + s.afterVolley + " strength after next volley",
        action: { kind: "fleet", mission: "HOLD", target, siege: s.id, owner: s.ownerId, ships },
      });
    else if (!v.rows.some(canSave))
      out.push({
        activity: "Expand",
        value: 94,
        subject: target,
        reason: "Withdraw before the next defense volley",
        action: { kind: "withdraw", target, siege: s.id },
      });
  }
  if (!strength || p.incoming || p.siege) return;
  for (const q of v.rows) {
    if (p.id === q.id || onWay(v, q.id)) continue;
    if (
      v.memory.recent?.some((m) => m.key === "SUPPORT/" + q.id && v.now - m.at < 30 * 60000) &&
      !q.siege
    )
      continue;
    const siege = alerts.sieges.find((s) => s.spaceObjectId === q.id);
    const occupiers = siege && v.occupations.get(siege.id);
    // Planetary guns only hurt the occupiers. Relief fights the visible
    // holding wings directly. Never infer the force of a pending attack.
    if (siege && (siege.failing || !occupiers)) continue;
    const response = formations(ships)
      .flatMap((wing) => {
        const eta = (v.launchAt ?? v.now) + flight(p, q, wing) * 1000;
        if (siege) {
          const uponArrival = occupationAt(siege, occupiers!, eta);
          if (!uponArrival) return [];
          const battle = resolveBattle(units(wing), uponArrival.ships);
          if (battle.attackerWon || battle.draw) return [{ wing, score: 1 + battle.ratio }];
          // A desperate strike can let the next automatic volley finish the job.
          return uponArrival.forecast(units(battle.defenderRemaining)).failing
            ? [{ wing, score: battle.ratio }]
            : [];
        }
        const timely = alerts.incoming.some(
          (f) =>
            f.target.id === q.id &&
            f.missionType !== "SCAN" &&
            +f.arrivalTime > eta &&
            +f.arrivalTime <= eta + 30 * 60000,
        );
        return timely ? [{ wing, score: power(v, wing) }] : [];
      })
      .sort((a, b) => b.score - a.score)[0];
    if (!response) continue;
    out.push({
      activity: "Defense",
      value: siege ? 147 : 111,
      subject: q.id,
      reason:
        (siege ? "Break the siege at " : "Guard ") +
        q.name +
        " · " +
        power(v, response.wing) +
        " attack",
      action: {
        kind: "fleet",
        mission: "SUPPORT",
        target: q.id,
        siege: siege?.id ?? null,
        owner: v.id,
        ships: response.wing,
      },
    });
  }
};
export const cooperate: Propose = (v, out) => {
  const { p } = v,
    ships = available(v, p);
  for (const r of v.rifts) {
    const target = r.id;
    if (
      r.joined &&
      p.incoming &&
      v.flights.some((f) => f.targetId === target && f.status === "HOLDING" && f.originId === p.id)
    ) {
      out.push({
        activity: "Rift",
        value: 116,
        subject: target,
        reason: "Recall from " + r.name + " to cover home",
        action: { kind: "recall", target },
      });
      continue;
    }
    if (
      r.joined ||
      p.incoming ||
      p.siege ||
      onWay(v, target) ||
      !power(v, ships) ||
      r.distance > v.policy.range
    )
      continue;
    const plan = r.recommend(ships);
    if (!plan || (plan.cost > plan.reward * 1000 && !r.colonies.length)) continue;
    out.push({
      activity: "Rift",
      value:
        48 +
        Math.min(20, plan.reward) -
        Math.min(24, plan.cost / 500) +
        (r.colonies.length ? 24 : 0) +
        (r.power ? 12 : 0) +
        (v.style === "Defender" ? 14 : 0) -
        r.distance / 2,
      subject: target,
      reason:
        "Join " +
        r.name +
        " · " +
        r.colonies.length +
        " colonies in range · " +
        r.power +
        " power on site · est. " +
        plan.reward +
        " Flux · " +
        plan.cost +
        " materials at risk",
      action: {
        kind: "fleet",
        mission: "HOLD",
        target,
        owner: null,
        siege: null,
        ships: plan.ships,
        riftLossLimit: plan.cost,
      },
    });
  }
};
