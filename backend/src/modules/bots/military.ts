import { gameConfig } from "../../config/balance";
import { conquestForecast, minimum, holdingPopulation, siegeDamage } from "../conquest/progress";
import { flight } from "../empire/operations";
import { total } from "../mining/rules";
import type { Propose } from "./economy";
import type { View } from "./observe";
import { random } from "./rules";

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
function available(v: View, p: View["p"]) {
  const reserve = Math.min(
    90,
    v.policy.reserve + (v.style === "Defender" ? 15 : 0) + (p.incoming ? 35 : 0),
  );
  return Object.fromEntries(
    Object.entries(p.home).flatMap(([type, count]) => {
      const n = Math.floor(count * (1 - reserve / 100));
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
  const raider = style === "Raider",
    pioneer = style === "Pioneer";
  const colony = p.home.COLONY_SHIP > 0 && v.license.free > 0;
  const attacking = v.flights.some(
    (f) => ["CONQUER", "ATTACK"].includes(f.missionType) && f.status !== "RETURNING",
  );
  const scanning = v.flights.filter(
    (f) => f.missionType === "SCAN" && f.status !== "RETURNING",
  ).length;
  const probes = p.home.SCANNER || 0;
  const units = Object.entries(ships).map(([type, count]) => ({ type, count }));
  const strength = holdingPopulation([{ ships: units }]);
  const losses = v.battles.filter((b) => b.attacking && !b.won && now - b.at < 6 * 3600000);
  const last = v.memory.recent ?? [];
  if (p.siege || p.incoming || losses.length >= 3) {
    notes.push("Preserve forces until the threat or losing streak passes");
    return;
  }
  for (const w of v.worlds) {
    const d = distance(p, w);
    if (w.protected || w.siege || d > v.policy.range || onWay(v, w.id)) continue;
    const r = w.report,
      neutral = w.owner === "SYSTEM";
    const recent = v.battles.filter((b) => b.attacking && b.x === w.x && b.y === w.y);
    const failed = losses.filter((b) => b.x === w.x && b.y === w.y);
    if (failed.length > 1 || recent.some((b) => now - b.at < 3600000)) continue;
    const label = w.name + " [" + w.x + ", " + w.y + "]";
    const bias = random(v.id + w.id)() * 12;
    if (
      !r?.ships ||
      now - r.fleetAt > (neutral ? 360 : raider ? 90 : 50) * 60000 ||
      recent.some((b) => b.at >= r.fleetAt)
    ) {
      if (probes < 2 || scanning >= (raider ? 2 : 1) || (r && now - r.at < 35 * 60000)) continue;
      if (last.filter((m) => m.key === "SCAN/" + w.id && now - m.at < 6 * 3600000).length >= 2)
        continue;
      const count = Math.min(probes, Math.max(neutral ? 4 : 6, r?.retry || 0));
      const mode = count < 5 || r?.failed || (r && !r.ships) ? "DEEP" : "STANDARD";
      out.push({
        activity: "Scan",
        subject: w.id,
        value:
          52 +
          (raider ? 15 : 0) +
          (colony ? 14 : 0) +
          bias -
          d * 0.55 +
          (neutral && !raider ? 5 : 0),
        reason:
          "Survey " +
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
    if (attacking || (failed.length && now - failed[0].at < 3 * 3600000)) continue;
    const defense = r.ships.reduce(
      (n, s) => n + (v.hulls[s.type]?.defVsFighter ?? 100) * s.count,
      0,
    );
    const risk = (raider ? 1.12 : 1.55) + losses.length * 0.35;
    const intel = Math.ceil((now - r.fleetAt) / 60000) + "m report · ~" + defense + " defense";
    const conquer = colony && (neutral || raider || (pioneer && bias > 8));
    const forecast = conquestForecast(
      {
        conquestPoints: 0,
        conquestPointsRequired: gameConfig.conquest.conquestPointsRequired,
        lastTickAt: new Date(now),
      },
      strength,
      new Date(now),
      neutral,
      siegeDamage(r.defense),
      units,
    );
    if (
      conquer &&
      (neutral || (strength >= minimum && !forecast.failing)) &&
      power(v, ships) >= risk * defense
    ) {
      out.push({
        activity: "Expand",
        subject: w.id,
        value: 99 + bias - d * 0.45 + (neutral && !raider ? 10 : 0),
        reason:
          (neutral ? "Settle " : "Besiege ") +
          label +
          " · " +
          intel +
          " · " +
          strength +
          " escort strength",
        action: {
          kind: "fleet",
          mission: "CONQUER",
          target: w.id,
          owner: w.owner,
          siege: null,
          ships: { ...ships, COLONY_SHIP: 1 },
        },
      });
    }
    if (
      !r.resources ||
      now - r.stockAt > 90 * 60000 ||
      total(r.resources) < 350 ||
      !strength ||
      recent.length >= 2
    )
      continue;
    const waves = [{ originId: p.id, ships }];
    let attack = power(v, ships);
    if (attack < risk * defense && raider && v.research.researched.includes("LOGISTICS")) {
      for (const q of v.rows) {
        if (q.id === p.id || q.siege || q.incoming || distance(q, w) > v.policy.range) continue;
        const extra = available(v, q);
        if (!power(v, extra)) continue;
        waves.push({ originId: q.id, ships: extra });
        attack += power(v, extra);
        if (attack >= risk * defense || waves.length === 3) break;
      }
    }
    if (attack < risk * defense) {
      notes.push(label + " · defenders too strong for a raid");
      continue;
    }
    out.push({
      activity: "Raid",
      subject: w.id,
      value:
        53 +
        (raider ? 24 : 0) +
        bias -
        d * 0.52 +
        Math.min(14, total(r.resources) / 600) -
        recent.length * 15,
      reason:
        "Raid " +
        label +
        " · " +
        intel +
        " · " +
        attack +
        " attack · last seen " +
        Math.floor(total(r.resources)) +
        " resources",
      action: {
        kind: "fleet",
        mission: "ATTACK",
        target: w.id,
        owner: w.owner,
        siege: null,
        ships,
        waves: waves.length > 1 ? waves : undefined,
        sync: true,
      },
    });
  }
};
export const respond: Propose = (v, out) => {
  const { p, alerts } = v;
  const ships = available(v, p);
  const strength = power(v, ships);
  for (const s of alerts.operations) {
    if (!s.ownerId || !s.failing || s.initiatorId !== v.id) continue;
    const target = s.spaceObjectId;
    if (v.flights.some((f) => f.targetId === target && f.status === "EN_ROUTE")) continue;
    if (
      strength &&
      s.afterVolley +
        holdingPopulation([
          { ships: Object.entries(ships).map(([type, count]) => ({ type, count })) },
        ]) >=
        minimum &&
      !p.incoming
    )
      out.push({
        activity: "Expand",
        value: 117,
        subject: target,
        reason: "Reinforce a faltering siege · " + s.afterVolley + " strength after next volley",
        action: { kind: "fleet", mission: "HOLD", target, siege: s.id, owner: s.ownerId, ships },
      });
    else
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
    const siege = alerts.sieges.find((s) => s.spaceObjectId === q.id);
    const eta = v.now + flight(p, q, ships) * 1000;
    if (
      siege
        ? +siege.resolutionAt < eta
        : !alerts.incoming.some(
            (f) => f.target.id === q.id && f.missionType !== "SCAN" && +f.arrivalTime > eta,
          )
    )
      continue;
    out.push({
      activity: "Defense",
      value: siege ? 147 : 111,
      subject: q.id,
      reason: (siege ? "Break the siege at " : "Guard ") + q.name + " · " + strength + " attack",
      action: {
        kind: "fleet",
        mission: "SUPPORT",
        target: q.id,
        siege: siege?.id ?? null,
        owner: v.id,
        ships,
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
      r.distance > v.policy.range ||
      (r.closesAt && +r.closesAt <= v.now + 1000 * flight(p, r, ships))
    )
      continue;
    out.push({
      activity: "Rift",
      value:
        53 +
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
        " power on site",
      action: { kind: "fleet", mission: "HOLD", target, owner: null, siege: null, ships },
    });
  }
};
