import type { Prisma } from "../../generated/prisma";
import { profileKey } from "../users/names";
import { defensePercent } from "../combat/engine";
import { waveDetails } from "./waves";

type Tx = Prisma.TransactionClient;
type Point = { id?: string; name: string; x: number; y: number };
type Ships = { type: string; count: number };
type Outcome = {
  nightDefense?: boolean;
  ratio: number;
  totalAttackerOffense: number;
  totalDefenderDefense: number;
  attackerRemaining: Record<string, number>;
  defenderRemaining: Record<string, number>;
};

// Only copy public fields. A SpaceObject can also contain stocks, units and orders.
export const location = ({ id, name, x, y }: Point) => ({ id, name, x, y });
export function commander(id: string, name: string | null) {
  if (id === "SYSTEM") return undefined;
  return { key: profileKey(id), name: name || "Commander" };
}
export async function participants(
  tx: Tx,
  attacker: string,
  defender: string,
  others: string[],
  owner?: string,
) {
  const ids = [...new Set([attacker, defender, ...others, ...(owner ? [owner] : [])])].filter(
    (id) => id !== "SYSTEM",
  );
  const rows = await tx.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, displayName: true },
  });
  const names = new Map(rows.map((u) => [u.id, commander(u.id, u.displayName)]));
  return {
    ids,
    attacker: names.get(attacker),
    defender: names.get(defender),
    owner: owner ? names.get(owner) : undefined,
    helpers: ids
      .filter((id) => id !== attacker && id !== defender && id !== owner)
      .map((id) => names.get(id)),
  };
}

// A garrison and any number of supporting fleets can have the same unit type.
// The combat resolver totals survivors across them, so group initial counts too.
function totals(ships: Ships[]) {
  const byType = new Map<string, number>();
  for (const { type, count } of ships) byType.set(type, (byType.get(type) ?? 0) + count);
  return Array.from(byType, ([type, count]) => ({ type, count }));
}
function survivors(before: Ships[], remaining: Record<string, number>) {
  // The engine omits wiped-out types. Preserve explicit zeroes in the archive.
  return Object.fromEntries(before.map(({ type }) => [type, remaining[type] ?? 0]));
}

export async function battleReports(
  tx: Tx,
  fleet: {
    id: string;
    userId: string;
    origin: Point | null;
    missionType: "ATTACK" | "CONQUER" | "SUPPORT";
  },
  world: Point & {
    planet: { ownerId: string };
    conquest?: { initiatorId: string; losses: number; startedAt: Date } | null;
    incomingFleets?: { userId: string }[];
  },
  battle: {
    attackerWon: boolean;
    draw: boolean;
    defenseLevel?: number;
    shieldLevel?: number;
    combatResult: Outcome;
    attackerShips: Ships[];
    defenderShips: Ships[];
    message?: string;
    lootedResources?: Record<string, number>;
  },
) {
  const { missionType, userId } = fleet;
  const { ownerId } = world.planet;
  const raid = missionType === "ATTACK";
  const relief = missionType === "SUPPORT";
  const { attackerWon, draw, combatResult, attackerShips, defenderShips, lootedResources } = battle;
  // In a relief battle, the arriving force fights the occupiers on the owner's behalf.
  const opponent = relief ? world.conquest!.initiatorId : ownerId;
  const { ids, ...profiles } = await participants(
    tx,
    userId,
    opponent,
    (world.incomingFleets ?? []).map((f) => f.userId),
    relief && ownerId !== userId ? ownerId : undefined,
  );
  const ended = raid || draw || (relief ? attackerWon : !attackerWon);
  const payload = {
    type: "COMBAT_REPORT",
    ...waveDetails(fleet.id),
    missionType,
    target: location(world),
    origin: fleet.origin && location(fleet.origin),
    spaceObjectId: world.id,
    targetName: world.name,
    targetX: world.x,
    targetY: world.y,
    ...profiles,
    attackerWon,
    draw,
    ratio: combatResult.ratio,
    defenseLevel: battle.defenseLevel,
    nightDefense: combatResult.nightDefense,
    defensePercent: battle.defenseLevel == null ? undefined : defensePercent(battle.defenseLevel),
    shieldLevel: battle.shieldLevel,
    ended,
    totalAttackerOffense: combatResult.totalAttackerOffense,
    totalDefenderDefense: combatResult.totalDefenderDefense,
    attackerShipsBefore: totals(attackerShips),
    attackerShipsAfter: survivors(attackerShips, combatResult.attackerRemaining),
    defenderShipsBefore: totals(defenderShips),
    defenderShipsAfter: survivors(defenderShips, combatResult.defenderRemaining),
    lootedResources,
    ...(relief &&
      ended &&
      world.conquest && {
        minutes: Math.ceil((Date.now() - +world.conquest.startedAt) / 60000),
        losses: world.conquest.losses + defenderShips.reduce((n, ship) => n + ship.count, 0),
      }),
  };
  await tx.message.createMany({
    data: ids.map((recipientId) => {
      const isAttacker = recipientId === userId || (relief && recipientId === ownerId);
      const won = isAttacker === attackerWon;
      const besieged = missionType === "CONQUER" && attackerWon && !isAttacker;
      let summary: string;
      if (draw) summary = "Draw";
      else if (raid && isAttacker) summary = won ? "Raid successful" : "Raid failed";
      else if (raid) summary = won ? "Raid repelled" : "Planet raided";
      else if (relief) summary = attackerWon ? "Siege broken" : "Relief repelled";
      else if (besieged) summary = "Planet under siege";
      else summary = attackerWon ? "Siege started" : "Invasion repelled";
      const message = besieged
        ? "Your shipyard has paused. Send relief or call for help to break the siege."
        : battle.message;
      return {
        senderId: "0",
        recipientId,
        title: summary + " · " + world.name,
        category: raid ? ("ATTACK" as const) : ("CONQUEST" as const),
        tags: [
          raid ? "attack" : "conquest",
          "combat",
          draw ? "draw" : won ? "victory" : "defeat",
          ...(recipientId === ownerId ? ["defense"] : []),
        ],
        body: JSON.stringify({ ...payload, isAttacker, message }),
      };
    }),
  });
}
