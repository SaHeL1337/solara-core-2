import type { MissionType } from "../../generated/prisma";
import type { Counts } from "../empire/holdings";
import type { Terms, Purchase } from "../market/rules";
import type { Ore } from "../mining/rules";

export const routines = ["Casual", "Regular", "Dedicated"];
export const roster = [
  ["Lio Marr", "Regular", "Harvester"],
  ["Nera Sol", "Regular", "Commander"],
  ["Mara Quin", "Casual", "Bastion"],
  ["Teva Wynn", "Casual", "Bastion"],
  ["Ari Cole", "Dedicated", "Commander"],
  ["Anja Rae", "Regular", "Harvester"],
  ["Sorin Grey", "Casual", "Bastion"],
  ["Jin Kade", "Regular", "Bastion"],
  ["Elia Rho", "Casual", "Harvester"],
  ["Dane Holt", "Casual", "Commander"],
  ["Luna Kess", "Regular", "Commander"],
  ["Kai Dorn", "Casual", "Harvester"],
] as const;
export const styles = ["Miner", "Raider", "Trader", "Defender", "Pioneer", "Builder"] as const;

// Deal a balanced set within each attendance group. Stable IDs make a repair
// repeatable even if the database returns the pilots in a different order.
export function assignStyles(pilots: { id: string; routine: string }[]) {
  const result = new Map<string, (typeof styles)[number]>();
  for (const routine of routines) {
    const group = pilots
      .filter((p) => p.routine === routine)
      .map((p) => ({ id: p.id, key: random(p.id + "/style")() }))
      .sort((a, b) => a.key - b.key || a.id.localeCompare(b.id));
    const offset = routine === "Dedicated" ? 4 : routine === "Casual" ? 2 : 0;
    group.forEach(({ id }, i) => result.set(id, styles[(i + offset) % styles.length]));
  }
  return result;
}

export const activities = [
  "Build",
  "Ships",
  "Research",
  "Mining",
  "Trade",
  "Freight",
  "Scan",
  "Raid",
  "Expand",
  "Defense",
  "Rift",
] as const;
export type Activity = (typeof activities)[number];
export type Options = {
  pause?: boolean;
  disabled?: Activity[];
  weights?: Partial<Record<Activity, number>>;
  range?: number;
  pace?: number;
  reserve?: number;
  focus?: Activity;
  expires?: number;
};
export function settings(values: Options[], now: number) {
  const weights: Partial<Record<Activity, number>> = {};
  const disabled = new Set<Activity>();
  let pause = false,
    range = 55,
    pace = 100,
    reserve = 25;
  for (const v of values) {
    pause ||= !!v.pause;
    for (const a of v.disabled ?? []) disabled.add(a);
    Object.assign(weights, v.weights);
    if (v.focus && v.expires && v.expires > now)
      weights[v.focus] = Math.min(160, (weights[v.focus] ?? 100) + 32);
    range = v.range ?? range;
    pace = v.pace ?? pace;
    reserve = v.reserve ?? reserve;
  }
  return { pause, disabled: [...disabled], weights, range, pace, reserve };
}
export type Policy = ReturnType<typeof settings>;
export type Intent =
  | { kind: "upgrade"; type: string; level: number }
  | { kind: "ship"; type: string; quantity: number }
  | { kind: "research"; type: string }
  | { kind: "license"; expected: number }
  | { kind: "exchange"; amount: number }
  | { kind: "list"; terms: Terms }
  | { kind: "accept"; offer: string; seconds: number; purchase: Purchase }
  | { kind: "cancel"; offer: string }
  | { kind: "balance"; ids: string[] }
  | { kind: "send"; target: string; cargo: Ore }
  | { kind: "withdraw"; target: string; siege: string }
  | { kind: "recall"; target: string }
  | { kind: "assign"; plan: string }
  | { kind: "automation"; ships: boolean }
  | {
      kind: "fleet";
      target: string;
      owner: string | null;
      mission: MissionType;
      riftLossLimit?: number;
      expectedNight?: boolean;
      expectedOutpost?: string;
      expeditionMode?: string;
      ships: Counts;
      mode?: string;
      siege: string | null;
      waves?: { originId: string; ships: Counts }[];
      sync?: boolean;
    };
export type Choice = {
  activity: Activity;
  action: Intent;
  value: number;
  reason: string;
  subject?: string;
};
export type Memory = {
  skill?: import("./profiles").Skill;
  contacts?: { key: string; at: number; scan: boolean }[];
  fleets?: Record<string, { at: number; value: number }>;
  recent?: { key: string; at: number }[];
  cursor?: number;
  index?: number;
  goal?: string;
};
export function random(seed: string) {
  let n = 2166136261;
  for (const c of seed) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}
export const actionKey = (a: Intent) =>
  a.kind === "fleet"
    ? a.mission + "/" + a.target
    : a.kind === "accept" || a.kind === "cancel"
      ? a.kind + "/" + a.offer
      : a.kind;
export function rank(candidates: Choice[], policy: Policy, seed: string, spread: number) {
  const rand = random(seed);
  return candidates
    .map((c) => ({
      ...c,
      score: Math.round(
        (c.value * (policy.weights[c.activity] ?? 100)) / 100 + (rand() - 0.5) * spread,
      ),
    }))
    .filter((c) => !policy.disabled.includes(c.activity) && !policy.pause && c.score > 0)
    .sort((a, b) => b.score - a.score);
}

const minute = 60000;
export function timetable(id: string, routine: string, now: number) {
  const rand = random(id);
  const tier = Math.max(0, routines.indexOf(routine));
  // A local waking day can cross midnight UTC. A stable time zone
  // keeps reminders, missed visits and rest windows consistent on restart.
  const offset = Math.floor(rand() * 24) * 60 * minute;
  const day = Math.floor((now - offset) / (1440 * minute));
  const start = day * 1440 * minute + offset;
  const r = random(id + "/" + day);
  const max = [3, 7, 15][tier],
    min = [1, 3, 7][tier];
  const count = r() < [0.14, 0.06, 0.02][tier] ? 0 : min + Math.floor(r() * (max - min + 1));
  const visits = Array.from({ length: count }, (_, i) =>
    Math.floor(start + ((i + 0.1 + 0.8 * r()) * 1000 * minute) / count),
  );
  return { day, start, end: start + 1020 * minute, visits, cap: [30, 75, 150][tier], tier };
}
export function nextVisit(id: string, routine: string, after: number) {
  for (let n = 0; n < 8; n++) {
    const plan = timetable(id, routine, after + n * 1440 * minute);
    const slot = plan.visits.find((t) => t > after + 5 * minute);
    if (slot) return slot;
  }
  return after + 8 * 1440 * minute;
}
