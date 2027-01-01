import { isNight } from "../combat/night";
import { checkProtection } from "../users/protection";
import { command, type CommandTx } from "../../lib/command";
import { waveIds } from "../fleet/waves";
import { spec } from "../rifts/rules";
import { lockHoldings, type Counts } from "./holdings";

type Wave = { originId: string; ships: Counts; expectedNight?: boolean };
type Mission = "ATTACK" | "HOLD" | "SUPPORT";
type Campaign = {
  targetId: string;
  expectedSiege: string | null;
  mission: Mission;
  waves: Wave[];
  sync: boolean;
  owner: string;
};

export function flight(
  origin: { x: number; y: number },
  target: { x: number; y: number },
  ships: Counts,
) {
  const speed = Math.min(...Object.keys(ships).map((k) => spec(k).distancePerSecond));
  return Math.ceil(Math.hypot(origin.x - target.x, origin.y - target.y) / speed);
}

// One explicit manifest, atomic launch. Independent fleets retain normal combat,
// casualties and housing at their home planets. Sync slows faster wings.
export async function launch(userId: string, input: Campaign, outer?: CommandTx) {
  const { targetId, mission, waves, sync, expectedSiege, owner } = input;
  if (
    typeof targetId !== "string" ||
    !["ATTACK", "HOLD", "SUPPORT"].includes(mission) ||
    !Array.isArray(waves) ||
    !waves.length
  )
    throw new Error("Choose a military mission and origins.");
  const ids = waves.map((w) => w.originId);
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => typeof id !== "string" || id === targetId)
  )
    throw new Error("Choose distinct launch planets.");
  return command(
    outer,
    async (tx) => {
      await lockHoldings(tx, userId, ids);
      const target = await tx.spaceObject.findUniqueOrThrow({
        where: { id: targetId },
        include: { planet: true, conquest: { where: { isActive: true } } },
      });
      const siege = target.conquest;
      if (
        !target.planet ||
        target.planet.ownerId !== owner ||
        (siege?.id ?? null) !== expectedSiege
      )
        throw new Error("Target changed. Review the mission.");
      if (mission === "SUPPORT") {
        if (!siege && owner !== userId) throw new Error("Only your own planets can be guarded.");
        if (
          siege &&
          (siege.initiatorId === userId ||
            (await tx.fleetMovement.count({ where: { targetId, userId, status: "HOLDING" } })))
        )
          throw new Error("You are fighting for the attacker.");
      } else if (owner === userId || !!siege !== (mission === "HOLD"))
        throw new Error("Choose the correct side of the battle.");
      await checkProtection(tx, userId, targetId, owner, mission);
      if (sync && !(await tx.researchedNode.count({ where: { userId, nodeId: "LOGISTICS" } })))
        throw new Error("Research Advanced Logistics first.");
      const origins = await tx.planet.findMany({
        where: { id: { in: ids }, ownerId: userId },
        select: { id: true, spaceObject: { select: { x: true, y: true } } },
      });
      const positions = new Map(origins.map((o) => [o.id, o.spaceObject]));
      const units: { origin: string; type: string; count: number; fleetMovementId: string }[] = [];
      const movementIds = waveIds(waves.length, sync);
      const flights = waves.map((w, index) => {
        const id = movementIds[index];
        if (!w.ships || !Object.keys(w.ships).length)
          throw new Error("Choose ships for each fleet.");
        for (const [type, count] of Object.entries(w.ships)) {
          if (!(spec(type)?.offense > 0) || !Number.isSafeInteger(count) || count <= 0)
            throw new Error("Choose positive warship counts.");
          units.push({ origin: w.originId, type, count, fleetMovementId: id });
        }
        return {
          id,
          originId: w.originId,
          seconds: flight(positions.get(w.originId)!, target, w.ships),
        };
      });
      const changed = await tx.$executeRaw`UPDATE "PlanetShip" s SET count=s.count-r.count FROM
     jsonb_to_recordset(${JSON.stringify(units)}::jsonb) r(origin text,type text,count int)
     WHERE s."planetId"=r.origin AND s.type=r.type AND s.count>=r.count`;
      if (changed !== units.length)
        throw new Error("Some ships are no longer available. No orders were sent.");
      const slowest = Math.max(...flights.map((f) => f.seconds)),
        startTime = new Date();
      if (
        mission === "ATTACK" &&
        owner !== "SYSTEM" &&
        flights.some(
          ({ seconds }, i) =>
            waves[i].expectedNight !== undefined &&
            waves[i].expectedNight !== isNight(+startTime + (sync ? slowest : seconds) * 1000),
        )
      )
        throw new Error("Night defense changed at arrival. Review your waves before launching.");
      await tx.fleetMovement.createMany({
        data: flights.map(({ id, originId, seconds }) => ({
          id,
          originId,
          userId,
          targetId,
          targetOwner: owner,
          missionType: mission,
          siegeId: expectedSiege,
          targetX: target.x,
          targetY: target.y,
          startTime,
          arrivalTime: new Date(+startTime + (sync ? slowest : seconds) * 1000),
        })),
      });
      await tx.fleetShip.createMany({ data: units.map(({ origin, ...s }) => s) });
      return { count: flights.length, seconds: slowest };
    },
    { timeout: 20000 },
  );
}
