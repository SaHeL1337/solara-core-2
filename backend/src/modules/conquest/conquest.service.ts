import { riftLabel } from "../rifts/labels";
import { command, type CommandTx } from "../../lib/command";
import { closeSiege, sendHome, history, notice } from "./siege";
import { participants } from "../fleet/reports";
import { conquestForecast, holdingPopulation, siegeDamage } from "../conquest/progress";
import { prisma } from "../../lib/prisma";
import { FleetMovementStatus } from "../../generated/prisma";

import { ships as shipConfigJson } from "../../config/balance";

export class ConquestService {
  async getActiveConquests(userId: string) {
    const conquests = await prisma.conquest.findMany({
      where: {
        isActive: true,
        OR: [
          { initiatorId: userId },
          { spaceObject: { planet: { ownerId: userId } } },
          { spaceObject: { incomingFleets: { some: { userId, status: FleetMovementStatus.HOLDING } } } },
        ],
      },
      include: {
        initiator: { select: { displayName: true } },
        spaceObject: {
          include: {
            planet: {
              include: {
                buildings: true,
                owner: { select: { displayName: true } },
              },
            },
            wormhole: true,
            incomingFleets: {
              where: { status: FleetMovementStatus.HOLDING },
              include: { ships: true },
            },
          },
        },
      },
    });

    return conquests.map((c) => {
      return {
        id: c.id,
        spaceObjectId: c.spaceObjectId,
        name: c.spaceObject.wormhole ? riftLabel(c.spaceObject.name) : c.spaceObject.name,
        type: c.spaceObject.type.toLowerCase(),
        x: c.spaceObject.x,
        y: c.spaceObject.y,
        initiatorId: c.initiatorId,
        conquestPoints: c.conquestPoints,
        conquestPointsRequired: c.conquestPointsRequired,
        initiatorName: c.initiator.displayName || "Unknown commander",
        startedAt: c.startedAt,
        planetType: c.spaceObject.planet?.planetType,
        ownerId: c.spaceObject.planet?.ownerId,
        ownerName: c.spaceObject.planet?.owner?.displayName || "Unclaimed",
        threatLevel: c.spaceObject.wormhole?.threatLevel,
        ...forecast(c, c.spaceObject.incomingFleets),
      };
    });
  }

  async getConquestStatus(spaceObjectId: string, userId: string) {
    const conquest = await prisma.conquest.findFirst({
      where: { spaceObjectId, isActive: true },
      include: {
        initiator: { select: { displayName: true } },
        spaceObject: {
          include: {
            planet: {
              include: {
                buildings: true,
                owner: { select: { displayName: true } },
              },
            },
            wormhole: true,
          },
        },
      },
    });

    if (!conquest) {
      return null;
    }

    // Get all holding fleets
    const holdingFleets = await prisma.fleetMovement.findMany({
      where: {
        targetId: spaceObjectId,
        status: FleetMovementStatus.HOLDING,
      },
      include: {
        ships: true,
        user: { select: { displayName: true, id: true } },
      },
    });

    // Breakdown fleets by player and calculate population
    const fleetsBreakdown = holdingFleets.map((f) => {
      let fleetPopulation = 0;
      const shipsBreakdown = f.ships
        .filter((s) => s.count > 0)
        .map((s) => {
          const shipCfg = (shipConfigJson as any)[s.type];
          const populationCost = shipCfg?.offense ? shipCfg.cost.population : 0;
          fleetPopulation += populationCost * s.count;
          return {
            type: s.type,
            count: s.count,
            population: populationCost,
          };
        });

      return {
        fleetId: f.id,
        userId: f.userId,
        displayName: f.user.displayName || "Unknown commander",
        username: f.user.id,
        ships: shipsBreakdown,
        totalPopulation: fleetPopulation,
      };
    });

    return {
      id: conquest.id,
      spaceObjectId: conquest.spaceObjectId,
      name: conquest.spaceObject.wormhole ? riftLabel(conquest.spaceObject.name) : conquest.spaceObject.name,
      type: conquest.spaceObject.type.toLowerCase(),
      x: conquest.spaceObject.x,
      y: conquest.spaceObject.y,
      initiatorId: conquest.initiatorId,
      conquestPoints: conquest.conquestPoints,
      conquestPointsRequired: conquest.conquestPointsRequired,
      initiatorName: conquest.initiator.displayName || "Unknown commander",
      planetType: conquest.spaceObject.planet?.planetType,
      ownerId: conquest.spaceObject.planet?.ownerId,
      ownerName: conquest.spaceObject.planet?.owner?.displayName,
      ...forecast(conquest, holdingFleets),
      history: conquest.history,
      losses: conquest.losses,
      startedAt: conquest.startedAt,
      fleets: fleetsBreakdown,

      isClosed: conquest.spaceObject.wormhole?.isClosed || false,
      threatLevel: conquest.spaceObject.wormhole?.threatLevel,
    };
  }

  async withdraw(userId: string, spaceObjectId: string, siegeId: string, outer?: CommandTx) {
    return command(outer, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${spaceObjectId} FOR UPDATE`;
      const c = await tx.conquest.findFirst({
        where: { spaceObjectId, isActive: true },
        include: { spaceObject: { include: { planet: { select: { ownerId: true } } } } },
      });
      if (!c || c.id !== siegeId) throw new Error("Siege has changed.");
      if (c.initiatorId === userId)
        return closeSiege(tx, c, "The attacker withdrew. Survivors are returning.");
      const fleets = await tx.fleetMovement.findMany({
        where: { userId, targetId: spaceObjectId, status: "HOLDING" },
        include: { ships: true },
      });
      if (!fleets.length) throw new Error("No supporting fleets here.");
      for (const f of fleets) await sendHome(tx, f);
      await tx.conquest.update({
        where: { id: c.id },
        data: { history: history(c, "Supporting fleets withdrew.") },
      });
      const { ids, ...profiles } = await participants(
        tx, c.initiatorId, c.spaceObject.planet!.ownerId, [userId],
      );
      for (const id of ids) {
        if (id !== userId)
          await notice(tx, id, c.spaceObject, "Supporting fleets withdrew. The siege continues.", profiles);
      }
    });
  }
}
function forecast(c: any, fleets: any[]) {
  const p = c.spaceObject.planet;
  const neutral = p?.ownerId === "SYSTEM";
  const defenseLevel = neutral
    ? 0
    : p?.buildings.find((b: any) => b.type === "PLANETARY_DEFENSE")?.level ?? 0;
  const result = conquestForecast(
    c,
    holdingPopulation(fleets),
    new Date(),
    neutral,
    siegeDamage(defenseLevel),
    fleets.flatMap((f) => f.ships),
  );
  return { ...result, defenseLevel };
}
export const conquestService = new ConquestService();
