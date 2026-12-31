import type { Chronicle, Prisma } from "../../generated/prisma";
import { cost } from "../../config/balance/points";
import { spec } from "../rifts/rules";
import { pirates } from "../frontier/pirates";
import { profileKey } from "../users/names";
import { waveDetails } from "../fleet/waves";
import { minute, total, type Ore } from "../mining/rules";
import type { Unit, resolveBattle } from "../combat/engine";

type Tx = Prisma.TransactionClient;
type Place = { id: string; name: string; x: number; y: number };
type Flight = { id: string; userId: string; originId: string | null; missionType: string };
type Siege = { id: string; startedAt: Date; initiatorId: string };
type Person = { key: string; name: string };
type Hull = Unit & { lost: number };
type Step = {
  type: string;
  attack: Hull[];
  defense: Hull[];
  actor?: Person;
  outcome?: string;
  waveNumber?: number;
  waveCount?: number;
  loot?: Ore;
  salvage?: Ore;
  debris?: number;
};
export const delay = 15 * minute;
const key = (id: string) => (id === "SYSTEM" ? "" : profileKey(id));
const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v));
const reveal = (at: Date) => new Date(+at + delay);

async function people(tx: Tx, ids: string[]) {
  const rows = await tx.user.findMany({
    where: { id: { in: ids.filter((i) => i !== "SYSTEM") } },
    select: { id: true, displayName: true },
  });
  return new Map(rows.map((u) => [u.id, { key: key(u.id), name: u.displayName || "Commander" }]));
}

function hulls(units: Unit[], after: number[]): Hull[] {
  const rows = new Map<string, Hull>();
  units.forEach(({ type, count }, i) => {
    if (!count) return;
    const h = rows.get(type) ?? { type, count: 0, lost: 0 };
    h.count += count;
    h.lost += count - after[i];
    rows.set(type, h);
  });
  return [...rows.values()];
}
const value = (units: Hull[]) =>
  units.reduce((sum, h) => sum + h.lost * (spec(h.type) ? cost(spec(h.type).cost) : 0), 0);

// The caller holds the contested planet/site lock. Every step and all totals
// commit with the corresponding fleet settlement. Origins are only counted.
async function append(
  tx: Tx,
  row: Chronicle,
  id: string,
  at: Date,
  step: Step,
  origin: string | null = null,
) {
  const attackLoss = value(step.attack),
    defenseLoss = value(step.defense);
  const ships = [...step.attack, ...step.defense].reduce((n, h) => n + h.lost, 0);
  const loot = step.loot ? total(step.loot) : 0;
  await tx.chronicleStep.create({
    data: {
      id,
      reportId: row.id,
      position: row.waves + 1,
      origin,
      detail: json({ ...step, at, attackLoss, defenseLoss }),
    },
  });
  return tx.chronicle.update({
    where: { id: row.id },
    data: {
      waves: { increment: 1 },
      ships: { increment: ships },
      attackLoss: { increment: attackLoss },
      defenseLoss: { increment: defenseLoss },
      damage: { increment: attackLoss + defenseLoss },
      debris: { increment: step.debris ?? 0 },
      loot: { increment: loot },
      ended: at,
      publish: row.siege ? null : reveal(at),
      outcome: row.siege ? row.outcome : step.outcome,
    },
  });
}

async function start(
  tx: Tx,
  place: Place,
  attacker: string,
  defender: string,
  kind: string,
  at: Date,
  siege?: Siege,
) {
  const participants = await people(tx, [attacker, defender]);
  return tx.chronicle.create({
    data: {
      kind,
      target: place.id,
      name: place.name,
      x: place.x,
      y: place.y,
      attacker: key(attacker),
      defender: key(defender),
      names: json({ attacker: participants.get(attacker), defender: participants.get(defender) }),
      started: siege?.startedAt ?? at,
      ended: at,
      siege: siege?.id,
      outcome: "pending",
      tier:
        kind === "pirate" ? Object.values(pirates).findIndex((p) => p.name === place.name) + 1 : 0,
    },
  });
}

async function siegeRow(tx: Tx, place: Place, owner: string, siege: Siege) {
  return (
    (await tx.chronicle.findUnique({ where: { siege: siege.id } })) ??
    start(tx, place, siege.initiatorId, owner, "siege", siege.startedAt, siege)
  );
}

export async function fight(
  tx: Tx,
  place: Place,
  owner: string,
  f: Flight,
  attacking: Unit[],
  defending: Unit[],
  result: ReturnType<typeof resolveBattle>,
  options: {
    siege?: Siege;
    pirate?: boolean;
    draw?: boolean;
    loot?: Ore;
    salvage?: Ore;
    debris?: number;
    at?: Date;
  } = {},
) {
  const at = options.at ?? new Date(),
    relief = f.missionType === "SUPPORT";
  const { siege, pirate } = options;
  const base = pirate ? "pirate" : f.missionType === "CONQUER" ? "siege" : "battle";
  let row: Chronicle | null = null;
  if (relief && siege) row = await siegeRow(tx, place, owner, siege);
  else if (!pirate) {
    // The manifest survives a worker restart. Prefer its first settled wing
    // even when a long interruption crosses the normal rolling window.
    const sync = waveDetails(f.id);
    if (sync.waveNumber && sync.waveNumber > 1) {
      const prefix = f.id.split(".")[0];
      const firstId =
        prefix +
        "." +
        String(1).padStart(String(sync.waveCount).length, "0") +
        "." +
        sync.waveCount;
      const first = await tx.chronicleStep.findUnique({
        where: { id: "fleet/" + firstId },
        select: { report: true },
      });
      const prior = first?.report;
      if (
        prior?.kind === "battle" &&
        prior.target === place.id &&
        prior.attacker === key(f.userId) &&
        prior.defender === key(owner)
      )
        row = prior;
    }
    row ??= await tx.chronicle.findFirst({
      where: {
        kind: "battle",
        target: place.id,
        attacker: key(f.userId),
        defender: key(owner),
        publish: { gt: at },
      },
      orderBy: { ended: "desc" },
    });
    if (row && base === "siege")
      row = await tx.chronicle.update({
        where: { id: row.id },
        data: { kind: base, siege: siege?.id, publish: null },
      });
  }
  row ??= await start(tx, place, f.userId, owner, base, at, siege);
  const a = hulls(attacking, result.attackerSurvivors),
    d = hulls(defending, result.defenderSurvivors);
  const outcome =
    options.draw || result.draw ? "draw" : result.attackerWon !== relief ? "attack" : "defense";
  return append(
    tx,
    row,
    "fleet/" + f.id,
    at,
    {
      type: relief ? "Relief" : pirate ? "Pirate raid" : base === "siege" ? "Invasion" : "Raid",
      attack: relief ? d : a,
      defense: relief ? a : d,
      outcome,
      actor: relief ? (await people(tx, [f.userId])).get(f.userId) : undefined,
      loot: options.loot,
      salvage: options.salvage,
      debris: options.debris,
      ...waveDetails(f.id),
    },
    relief ? null : f.originId,
  );
}

export async function reinforce(
  tx: Tx,
  place: Place,
  owner: string,
  c: Siege,
  f: Flight & { ships: Unit[] },
) {
  const row = await siegeRow(tx, place, owner, c);
  await append(
    tx,
    row,
    "fleet/" + f.id,
    new Date(),
    {
      type: "Reinforcement",
      attack: hulls(
        f.ships,
        f.ships.map((s) => s.count),
      ),
      defense: [],
      actor: (await people(tx, [f.userId])).get(f.userId),
      ...waveDetails(f.id),
    },
    f.originId,
  );
}

export async function volley(
  tx: Tx,
  place: Place,
  owner: string,
  c: Siege & { lastTickAt: Date },
  counts: number[],
  after: Unit[],
) {
  const row = await siegeRow(tx, place, owner, c);
  const attack = hulls(
    after.map((u, i) => ({ type: u.type, count: counts[i] })),
    after.map((u) => u.count),
  );
  await append(tx, row, "volley/" + c.id + "/" + Number(c.lastTickAt), new Date(), {
    type: "Planetary defense",
    attack,
    defense: [],
  });
}

export async function finishSiege(
  tx: Tx,
  place: Place,
  owner: string,
  c: Siege,
  outcome: "withdrawn" | "captured" | "relieved",
  eliminated: boolean,
  scuttled: Unit[],
) {
  const at = new Date();
  const row = await siegeRow(tx, place, owner, c);
  if (scuttled.some((s) => s.count > 0))
    await append(tx, row, "fall/" + c.id, at, {
      type: "Lost with colony",
      attack: [],
      defense: hulls(
        scuttled,
        scuttled.map(() => 0),
      ),
    });
  const settled = owner === "SYSTEM" && outcome === "captured";
  const count = settled ? await tx.planet.count({ where: { ownerId: c.initiatorId } }) : 0;
  await tx.chronicle.update({
    where: { id: row.id },
    data: {
      kind: settled ? "colony" : "siege",
      outcome,
      eliminated,
      ended: at,
      publish: reveal(at),
      milestone: count === 2 || count === 5 || (count > 0 && count % 10 === 0),
    },
  });
}

export async function closure(
  tx: Tx,
  place: Place,
  opened: Date,
  at: Date,
  tier: number,
  entries: { userId: string; work: number }[],
) {
  const crew = entries.filter((e) => e.work > 0).sort((a, b) => b.work - a.work);
  const names = await people(
    tx,
    crew.map((e) => e.userId),
  );
  const contributors = crew.map((e) => ({
    ...names.get(e.userId),
    share: Math.round(e.work * 10000) / 100,
  }));
  await tx.chronicle.create({
    data: {
      kind: "rift",
      target: place.id,
      name: place.name,
      x: place.x,
      y: place.y,
      attacker: contributors[0]?.key ?? "",
      defender: "",
      names: {},
      contributors: json(contributors),
      started: opened,
      ended: at,
      publish: reveal(at),
      tier,
      outcome: "sealed",
    },
  });
}
