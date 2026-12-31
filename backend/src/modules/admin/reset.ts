import { neutralWorld } from "../resources/population";
import { asteroidSlots } from "../map/map.generator";
import { loseMarket } from "../market/settlement";
import { gameConfig, mines, rules } from "../../config/balance";
import type { Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { closeSiege, notice } from "../conquest/siege";
import { cancelScan } from "../scans/scan.service";
import { createSector, lockGalaxy, recreateHome } from "../map/sector.service";
import { lockField } from "../mining/mining.service";

type Tx = Prisma.TransactionClient;
export class ResetError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Avoid growing the galaxy by thirteen systems on every opening playtest.
// Only recycle a lone starter home and its ordinary deposits. Leave shared
// systems, other commanders' destinations and their mining sites in place.
async function starterSite(tx: Tx, userId: string, ids: string[]) {
  if (ids.length !== 1) return;
  const home = await tx.spaceObject.findUniqueOrThrow({
    where: { id: ids[0] },
    include: { system: { include: { star: true } } },
  });
  const { system, systemId, x, y } = home;
  if (!systemId || !system || system.legacy || x !== system.star.x + 6 || y !== system.star.y)
    return;
  if (
    await tx.planet.count({
      where: {
        spaceObject: { systemId },
        ownerId: { notIn: ["SYSTEM", userId] },
      },
    })
  )
    return;
  const fields = await tx.spaceObject.findMany({
    where: { systemId, asteroid: { rarity: { lt: 5 } } },
    select: { id: true, x: true, y: true },
    orderBy: { id: "asc" },
  });
  if (fields.length !== asteroidSlots(system.star, 1)) return;
  for (const field of fields) await lockField(tx, field.id);
  const objects = [home.id, ...fields.map((f) => f.id)];
  if (
    await tx.fleetMovement.findFirst({
      where: {
        targetId: { in: objects },
        userId: { not: userId },
      },
    })
  )
    return;
  return { systemId, x, y, fields, objects };
}

export async function recallVisitors(
  tx: Tx, userId: string, ids: string[], reason: "restarted" | "left the galaxy",
) {
  // Closing a siege normally also resumes the defender's shipyard and
  // sends third-party reinforcements home with their surviving ships.
  const sieges = await tx.conquest.findMany({
    where: {
      isActive: true,
      OR: [{ initiatorId: userId }, { spaceObjectId: { in: ids } }],
    },
  });
  for (const siege of sieges) {
    await closeSiege(tx, siege, "Siege ended because a commander " + reason + ".");
  }
  // Recall other players' probes, guards and approaching fleets. Only charge
  // them for travel already flown, excluding any time spent scanning.
  const recalls = await tx.$queryRaw<{
    userId: string; missionType: string; id: string; name: string; x: number; y: number;
  }[]>`
    WITH recalled AS (UPDATE "FleetMovement"
       SET status='RETURNING', "returnArrivalTime"=CURRENT_TIMESTAMP +
           GREATEST(interval '0 seconds', LEAST(CURRENT_TIMESTAMP-"startTime",
             "arrivalTime"-"startTime"-coalesce("scanSeconds",0)*interval '1 second'))
     WHERE "targetId"=ANY(${ids}::text[]) AND "userId"<>${userId}
       AND status IN ('EN_ROUTE','OPERATING','HOLDING')
     RETURNING "userId","missionType","targetId")
    SELECT DISTINCT r."userId",r."missionType",s.id,s.name,s.x,s.y
    FROM recalled r JOIN "SpaceObject" s ON s.id=r."targetId"`;
  // One receipt per mission and destination even for a multi-wave launch.
  for (const { userId: recipient, missionType, ...target } of recalls) {
    if (missionType === "SCAN") await cancelScan(tx, recipient, target);
    else await notice(tx, recipient, target,
      "Orders cancelled. The commander " + reason + ". Your ships are returning home.",
      { missionType, ended: true },
    );
  }
}

async function endOperations(tx: Tx, userId: string, ids: string[]) {
  await recallVisitors(tx, userId, ids, "restarted");
  await tx.conquest.deleteMany({ where: { initiatorId: userId } });
  await tx.fleetMovement.deleteMany({ where: { userId } });
  await loseMarket(tx,ids,new Date());
  await tx.freight.deleteMany({ where: { userId } });
  await tx.riftRaid.deleteMany({ where: { ownerId: userId } });
  await tx.riftContribution.deleteMany({ where: { userId } });
}

// Colonies left behind remain inhabitable and retain their map positions and
// planet types. Empty warehouses and basic mines prevent farming old stock.
async function retirePlanets(tx: Tx, ids: string[], recycle: string[]) {
  if (!ids.length) return;
  const where = { planetId: { in: ids } };
  await tx.shipQueue.deleteMany({ where });
  await tx.buildingQueue.deleteMany({ where });
  await tx.planetShip.deleteMany({ where });
  await tx.planetBuilding.deleteMany({ where });
  const former = await tx.planet.findMany({
    where: { id: { in: ids, notIn: recycle } },
    select: { id: true, planetType: true },
  });
  // Remove planet-specific tags, scans, automation and freight settings.
  await tx.planet.deleteMany({ where: { id: { in: ids } } });
  if (recycle.length) await tx.spaceObject.deleteMany({ where: { id: { in: recycle } } });
  if (!former.length) return;
  await tx.spaceObject.updateMany({
    where: { id: { in: ids } },
    data: { name: "Abandoned colony", titanium: 0, silicate: 0, isotope: 0, updatedAt: new Date() },
  });
  const { buildings, ...population } = neutralWorld(mines.map(type => ({type, level:1})));
  await tx.planet.createMany({
    data: former.map((p) => ({
      ...p,
      ownerId: "SYSTEM",
      ...population,
      storageCapacity: rules.baseStorage,
    })),
  });
  await tx.planetBuilding.createMany({
    data: former.flatMap((p) => buildings.map(b => ({ planetId: p.id, ...b }))),
  });
}

export function resetPlayer(userId: string, expectedStart: string) {
  return prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      // Serialize with the daily ranking snapshot so old points cannot reappear.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73510428)`;
      // Finish any concurrent rift tick before clearing its contribution and
      // rewards. The rift worker locks the wormhole before crediting users.
      await tx.$queryRaw`
        SELECT id FROM "Wormhole" WHERE NOT "isClosed" AND id IN (
          SELECT "wormholeId" FROM "RiftContribution" WHERE "userId"=${userId}
          UNION SELECT "wormholeId" FROM "RiftRaid" WHERE "ownerId"=${userId} AND result IS NULL
          UNION SELECT "targetId" FROM "FleetMovement"
            WHERE "userId"=${userId} AND status IN ('HOLDING','EN_ROUTE') AND "missionType"='HOLD'
        ) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const player = await tx.user.findUnique({ where: { id: userId } });
      if (!player) throw new ResetError(404, "Player not found.");
      if (userId === "SYSTEM" || player.isNpc)
        throw new ResetError(400, "Only player accounts can restart.");
      if (player.riftJoinedAt.toISOString() !== expectedStart)
        throw new ResetError(
          409,
          "This player has already restarted or finished setup. Refresh the list.",
        );
      // A capture must finish entirely before or after a reset. Lock outgoing
      // siege targets too, but retire only worlds the player still owns.
      const planets = await tx.$queryRaw<{ id: string; ownerId: string }[]>`
        SELECT p.id, p."ownerId" FROM "Planet" p JOIN "SpaceObject" s ON p.id=s.id
        WHERE p."ownerId"=${userId} OR p.id IN (
          SELECT "spaceObjectId" FROM "Conquest" WHERE "initiatorId"=${userId} AND "isActive"
        ) ORDER BY p.id FOR UPDATE OF p,s`;
      const ids = planets.filter((p) => p.ownerId === userId).map((p) => p.id);
      const site = await starterSite(tx, userId, ids);
      await endOperations(tx, userId, ids);
      await tx.user.upsert({
        where: { id: "SYSTEM" },
        update: {},
        create: { id: "SYSTEM", flux: 0 },
      });
      await retirePlanets(tx, ids, site?.objects ?? []);
      await tx.frontierReward.deleteMany({ where: { userId } });
      await tx.spaceObject.updateMany({
        where: { discoveredBy: userId }, data: {discoveredBy:null,discoveryOrigin:null,publicAt:null},
      });
      await tx.spaceObject.updateMany({
        where: { leadOwnerId: userId },
        data: { leadOwnerId: null, publicAt: null },
      });
      await tx.fluxTrade.deleteMany({ where: { userId } });
      await tx.highscore.deleteMany({ where: { userId } });
      await tx.message.deleteMany({ where: { recipientId: userId } });
      await tx.scanReport.deleteMany({ where: { userId } });
      await tx.researchQueue.deleteMany({ where: { userId } });
      await tx.researchedNode.deleteMany({ where: { userId } });
      await tx.planetTemplate.deleteMany({ where: { userId } });
      await tx.tag.deleteMany({ where: { userId } });
      const now = new Date();
      await tx.user.update({
        where: { id: userId },
        data: {
          displayName: null,
          playerClass: null,
          isSetupComplete: false,
          isDefeated: false,
          flux: gameConfig.newPlayerSetup.flux,
          colonyLicenses: 1,
          discoveryProgress: 0, analysisPoints: 0, analysisStage: 0, mineFinds: [],
          freightPaused: false,
          freightCheck: null,
          researchGoalId: null,
          lastUpdate: now,
          riftJoinedAt: now,
        },
      });
      if (site) await recreateHome(tx, userId, site);
      else {
        const old = await tx.spaceObject.findMany({where:{id:{in:ids}},select:{systemId:true}});
        await createSector(tx, userId, old.flatMap(s=>s.systemId?[s.systemId]:[]));
      }
    },
    { timeout: 30000 },
  );
}
