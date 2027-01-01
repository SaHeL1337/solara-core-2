import { spec } from "../rifts/rules";
import { profileKey } from "../users/names";
import { total } from "../mining/rules";

export const historyMs = 72 * 3600000;
type Encounter = {
  key: string;
  name: string;
  at: number;
  origin?: string;
  target: string;
  light: number;
  heavy: number;
  damage: number;
};

// Only personal battle reports reveal weapons. Keep this history independent
// of pirate traffic and the short decision journal.
export function encounters(messages: { body: string; createdAt: Date }[], id: string, now: number) {
  const self = profileKey(id);
  const events: Encounter[] = [];
  for (const message of messages) {
    const at = +message.createdAt;
    if (at > now || now - at >= historyMs) continue;
    try {
      const b = JSON.parse(message.body);
      if (
        b.type !== "COMBAT_REPORT" ||
        b.isAttacker !== false ||
        !["ATTACK", "CONQUER"].includes(b.missionType) ||
        b.defender?.key !== self ||
        !b.attacker?.key ||
        b.attacker.key === self ||
        !b.target?.id
      )
        continue;
      let light = 0,
        heavy = 0;
      let damage = b.lootedResources ? total(b.lootedResources) : 0;
      for (const { type, count } of b.attackerShipsBefore) {
        const hull = spec(type);
        if (!hull?.offense || !(count > 0)) continue;
        if (hull.offenseType === "BATTLESHIP") heavy += count * hull.offense;
        else light += count * hull.offense;
      }
      if (light + heavy < 5 * spec("FIGHTER").offense) continue;
      for (const { type, count } of b.defenderShipsBefore ?? []) {
        const cost = spec(type)?.cost;
        if (cost) damage += Math.max(0, count - (b.defenderShipsAfter?.[type] ?? 0)) * total(cost);
      }
      events.push({
        key: b.attacker.key,
        name: b.attacker.name,
        at,
        origin: b.origin?.id,
        target: b.target.id,
        light,
        heavy,
        damage,
      });
    } catch {
      // Ignore an obsolete report without losing the rest.
    }
  }
  return events;
}

// Separate sorties count more than a burst of synchronized waves.
export function rivals(events: Encounter[], now: number) {
  const groups = new Map<string, Encounter[]>();
  for (const e of events) {
    const group = groups.get(e.key) ?? [];
    group.push(e);
    groups.set(e.key, group);
  }
  return [...groups.values()]
    .map((group) => {
      group.sort((a, b) => b.at - a.at);
      const latest = group[0];
      let runs = 0,
        previous = Infinity,
        damage = 0,
        strength = 0,
        heavy = 0,
        light = 0;
      for (const e of group) {
        if (previous - e.at >= 15 * 60000) {
          runs++;
          previous = e.at;
        }
        const weight = 1 - (now - e.at) / historyMs;
        damage += e.damage;
        strength = Math.max(strength, weight * (e.light + e.heavy));
        heavy += weight * e.heavy;
        light += weight * e.light;
      }
      return {
        key: latest.key,
        name: latest.name,
        at: latest.at,
        origin: latest.origin,
        runs,
        damage,
        weapons: light >= heavy ? "light" : "heavy",
        pressure: Math.ceil(
          (strength / spec("FIGHTER").offense) *
            (1 + Math.min(2, runs - 1) * 0.25) *
            (damage ? 1 : 0.5),
        ),
      };
    })
    .sort((a, b) => b.pressure - a.pressure);
}
