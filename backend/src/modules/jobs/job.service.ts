import { protectionUntil } from "../users/protection";
import {interruptOffers} from "../market/settlement";
import { storageLimit } from "../resources/storage";
import { returnEmptyFleets } from "./returns";
import { finishShips, finishBuildings } from "./production";
import { holdings, lockHoldings, saveStocks } from "../empire/holdings";
import { affectsProduction } from "../resources/production";
import { advanceMining, deliver } from "../mining/mining.service";
import { resolveScan } from "../scans/scan.service";
import { lockRift } from "../rifts/events";
import { closeSiege, release, notice, history, sendHome } from "../conquest/siege";
import { interval, targets, volley, conquestChange, holdingPopulation, siegeDamage } from "../conquest/progress";
import { QueueStatus, FleetMovementStatus, MissionType, SpaceObjectType } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";

import { getBuildingLevel } from "../buildings/buildings.service";

import { MessageCategory } from "../../generated/prisma";
import { ResourceService } from "../resources/resourc.service";
import { gameConfig, ships as shipConfigJson } from "../../config/balance";

export class JobService {
  async processCompletedBuildings() {
    await finishBuildings();
  }

  async processCompletedResearch() {
    try {
      const completedQueues = await prisma.researchQueue.findMany({
        where: {
          status: QueueStatus.BUILDING,
          finishedAt: {
            lte: new Date(),
          },
        },
      });

      for (const queueItem of completedQueues) {
        await prisma.$transaction(async (tx: any) => {
          const item = await tx.researchQueue.findUnique({ where: { id: queueItem.id } });
          if (!item || item.status !== QueueStatus.BUILDING) return;

          // Settle elapsed time at the old rate before activating empire-wide bonuses.
          if (affectsProduction(item.nodeId)) {
            const planets = await tx.planet.findMany({
              where: { ownerId: item.userId },
              select: { id: true },
              orderBy: { id: "asc" },
            });
            if (planets.length) {
              const ids = planets.map((p: { id: string }) => p.id);
              await lockHoldings(tx, item.userId, ids);
              const now = new Date();
              const { rows } = await holdings(item.userId, tx, ids, now);
              await saveStocks(tx, rows, now);
            }
          }
          await tx.researchedNode.create({
            data: {
              userId: item.userId,
              nodeId: item.nodeId,
              level: 1,
            },
          });

          await tx.researchQueue.update({
            where: { id: queueItem.id },
            data: { status: QueueStatus.COMPLETED },
          });

          await tx.researchQueue.delete({ where: { id: queueItem.id } });
        });
      }
    } catch (error) {
      console.error("Error processing completed research:", error);
    }
  }

  async processCompletedShips() {
    await finishShips();
  }

  async processFleetMovements() {
    try {
      const now = new Date();
      await prisma.fleetMovement.updateMany({
        where: { missionType: "SCAN", status: "EN_ROUTE", operateAt: { lte: now } },
        data: { status: "OPERATING" },
      });
      await advanceMining(now);
      for (const guard of await prisma.fleetMovement.findMany({
        where: { status: "HOLDING", guardUntil: { lte: now } },
        include: { ships: true },
      }))
        await sendHome(prisma, guard);
      const arrivingFleets = await (prisma as any).fleetMovement.findMany({
        where: {
          status: { in: ["EN_ROUTE", "OPERATING"] },
          OR: [{ missionType: { not: "MINE" } }, { targetId: null }],
          arrivalTime: { lte: now },
        },
        orderBy: [{ arrivalTime: "asc" }, { startTime: "asc" }],
        include: { ships: true, origin: true, target: true },
      });

      for (const fleet of arrivingFleets) {
        await this.handleFleetArrivalAtTarget(fleet);
      }

      // 2. Process RETURNING fleets that have arrived back home
      await returnEmptyFleets(new Date());
      const returningFleets = await (prisma as any).fleetMovement.findMany({
        where: {
          status: FleetMovementStatus.RETURNING,
          returnArrivalTime: { lte: new Date() },
        },
        include: { ships: true, resources: true },
      });

      for (const fleet of returningFleets) {
        await this.handleFleetArrivalAtHome(fleet);
      }
    } catch (error) {
      console.error("Error processing fleet movements:", error);
    }
  }

  private async handleFleetArrivalAtTarget(fleet: any) {
    console.log(`Fleet ${fleet.id} arrived at target ${fleet.targetId} (Mission: ${fleet.missionType})`);

    await prisma.$transaction(async (tx: any) => {
      const { id, missionType, targetId, ships } = fleet;

      if (fleet.target?.type === "PLANET" && missionType !== "SCAN") {
        await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${targetId} FOR UPDATE`;
        const claimed = await tx.fleetMovement.updateMany({
          where: { id, status: "EN_ROUTE" },
          data: { status: "OPERATING" },
        });
        if (!claimed.count) return;
      }
      if (fleet.target?.type === SpaceObjectType.WORMHOLE && targetId) {
        const rift = await lockRift(tx, targetId);
        // A closure or withdrawal may have recalled this fleet since the worker queried it.
        await tx.fleetMovement.updateMany({
          where: { id, status: FleetMovementStatus.EN_ROUTE },
          data:
            rift && !rift.isClosed && missionType === MissionType.HOLD
              ? { status: FleetMovementStatus.HOLDING }
              : {
                  status: FleetMovementStatus.RETURNING,
                  returnArrivalTime: new Date(
                    Date.now() + fleet.arrivalTime.getTime() - fleet.startTime.getTime(),
                  ),
                },
        });
        return;
      }

      if (missionType === MissionType.MINE) {
        // Only orphaned expeditions reach this path. Return their ships normally.
      } else if (missionType === MissionType.SCAN) {
        if (!(await resolveScan(tx, id))) return;
      } else if (["CONQUER", "HOLD", "ATTACK", "SUPPORT"].includes(missionType)) {
        await this.planetArrival(tx, fleet);
      }

      // For HOLD and CONQUER (successful), the fleet stays as HOLDING — skip the return logic
      // Re-check fleet status since handlers may have changed it
      const updatedFleet = await tx.fleetMovement.findUnique({ where: { id } });
      if (updatedFleet && updatedFleet.status === FleetMovementStatus.HOLDING) {
        return; // Fleet is holding, don't set to returning
      }

      // Check if there are any ships left to return (colony ships may have been consumed)
      const remainingShips = await tx.fleetShip.findMany({
        where: { fleetMovementId: id, count: { gt: 0 } },
      });

      if (remainingShips.length === 0) {
        // No ships left — mark as completed directly
        await tx.fleetMovement.update({
          where: { id },
          data: { status: FleetMovementStatus.COMPLETED },
        });
      } else {
        const travelDuration =
          fleet.arrivalTime.getTime() - fleet.startTime.getTime() - (fleet.scanSeconds ?? 0) * 1000;
        const returnArrivalTime = new Date(Date.now() + Math.max(0, travelDuration));

        await tx.fleetMovement.update({
          where: { id },
          data: {
            status: FleetMovementStatus.RETURNING,
            returnArrivalTime,
          },
        });
      }
    });
  }

  private async planetArrival(tx: any, fleet: any) {
    const { id, userId, targetId, missionType } = fleet;
    if (!targetId) return;
    // Reinforcing a siege or guarding a quiet colony does not fight visitors.
    // Avoid loading every previous wing again for each new arrival.
    const needsVisitors = missionType !== "HOLD" && !(missionType === "SUPPORT" && !fleet.siegeId);
    const target = await tx.spaceObject.findUnique({
      where: { id: targetId },
      include: {
        planet: { include: { ships: true } },
        conquest: { where: { isActive: true } },
        incomingFleets: needsVisitors && { where: { status: "HOLDING" }, include: { ships: true } },
      },
    });
    if (!target?.planet) return;
    const p = target.planet,
      c = target.conquest,
      visitors = target.incomingFleets ?? [];
    const own = p.ownerId === userId;
    if (
      (fleet.targetOwner && fleet.targetOwner !== p.ownerId) ||
      (missionType !== "SUPPORT" && await protectionUntil(p.ownerId, tx)) ||
      fleet.siegeId !== (c?.id ?? null) ||
      (own && missionType !== "SUPPORT") ||
      (!own && !c && missionType === "SUPPORT") ||
      (!c && missionType === "HOLD") ||
      (c && missionType === "SUPPORT" && visitors.some((f: any) => f.userId === userId))
    ) {
      return notice(
        tx,
        userId,
        target,
        "Orders canceled. Situation changed before arrival. Returning home.",
        { ended: true },
      );
    }
    if (missionType === "HOLD" || (!c && missionType === "SUPPORT")) {
      await tx.fleetMovement.update({
        where: { id },
        data: { status: "HOLDING", guardUntil: c ? null : new Date(Date.now() + 1800000) },
      });
      if (c)
        await tx.conquest.update({
          where: { id: c.id },
          data: {
            history: history(c, "Reinforcements arrived · +" + holdingPopulation([fleet]) + " strength"),
          },
        });
      else
        await notice(
          tx,
          userId,
          target,
          "Guard on duty for 30 minutes. Survivors will return automatically.",
          { ended: true },
        );
      return;
    }
    const relief = missionType === "SUPPORT";
    const opening = missionType === "CONQUER";
    const local = relief ? [] : p.ships.filter((s: any) => s.count > 0);
    const defenders = [
      ...local,
      ...visitors.flatMap((f: any) => f.ships.filter((s: any) => s.count > 0)),
    ];
    const attackerShips = fleet.ships.map(({ type, count }: any) => ({ type, count }));
    const combatResult = this.resolveTribalWarsCombat(attackerShips, defenders);
    const attackerWon = !defenders.length || combatResult.attackerWon;
    const before = defenders.map(({ type, count }: any) => ({ type, count }));
    let losses = 0,
      defLosses = 0;
    for (const s of fleet.ships) {
      const remaining =
        attackerWon && !(opening && s.type === "COLONY_SHIP")
          ? (combatResult.attackerRemaining[s.type] ?? 0)
          : 0;
      if (s.type !== "COLONY_SHIP") losses += s.count - remaining;
      await release(tx, fleet.originId, s.type, s.count - remaining);
      await tx.fleetShip.update({ where: { id: s.id }, data: { count: remaining } });
      combatResult.attackerRemaining[s.type] = remaining;
      s.count = remaining;
    }
    combatResult.defenderRemaining = {};
    for (const s of defenders) {
      const remaining = Math.floor(s.count * (1 - combatResult.defenderLossRatio));
      const origin = s.planetId ?? visitors.find((v: any) => v.id === s.fleetMovementId)?.originId;
      await release(tx, origin, s.type, s.count - remaining);
      defLosses += s.count - remaining;
      await (s.planetId ? tx.planetShip : tx.fleetShip).update({
        where: { id: s.id },
        data: { count: remaining },
      });
      s.count = remaining;
      combatResult.defenderRemaining[s.type] = (combatResult.defenderRemaining[s.type] ?? 0) + remaining;
    }
    if (!relief) for (const v of visitors) if (!v.ships.some((s: any) => s.count)) await sendHome(tx, v);
    if (relief) {
      const message = attackerWon
        ? "Siege broken. Survivors are returning."
        : "Relief repelled. " + defLosses + " occupying ships destroyed.";
      const updated = { ...c, losses: c.losses + defLosses };
      if (attackerWon) await closeSiege(tx, updated, message);
      else
        await tx.conquest.update({
          where: { id: c.id },
          data: { history: history(c, message), losses: updated.losses },
        });
      if (!own || !attackerWon) await notice(tx, userId, target, message, { ended: attackerWon });
      return;
    }
    if (opening) {
      if (!attackerWon) {
        for (const who of [userId, p.ownerId])
          await notice(
            tx,
            who,
            target,
            "Invasion repelled. Colony Ship and escorts destroyed. " +
              defLosses +
              " defending ships lost.",
            { ended: true },
          );
        return;
      }
      const colonizing = p.ownerId === "SYSTEM";
      const lastStand = !colonizing && (await tx.planet.count({ where: { ownerId: p.ownerId } })) === 1;
      await tx.conquest.deleteMany({ where: { spaceObjectId: targetId, isActive: false } });
      const message =
        (colonizing ? "Settlement started" : "Siege started") +
        ". Colony Ship consumed. " +
        losses +
        " escorts lost. " +
        defLosses +
        " defenders lost.";
      await interruptOffers(tx,targetId,"Siege began");
      const siege = await tx.conquest.create({
        data: {
          spaceObjectId: targetId,
          initiatorId: userId,
          conquestPointsRequired: gameConfig.conquest.conquestPointsRequired,
          lastStand,
          losses,
          history: history({ history: [] }, message),
        },
      });
      await tx.fleetMovement.update({ where: { id }, data: { status: "HOLDING", siegeId: siege.id } });
      await tx.shipQueue.updateMany({
        where: { planetId: targetId, status: "BUILDING" },
        data: { pausedAt: new Date() },
      });
      await notice(tx, userId, target, message);
      await notice(
        tx,
        p.ownerId,
        target,
        "Planet under siege. Shipyard paused. Send relief or call for help.",
      );
      return;
    }
    const defenderShips = before,
      holdingFleets = visitors;
    const lootedResources = { titanium: 0, silicate: 0, isotope: 0 };

    if (attackerWon) {
      // Calculate remaining total cargo capacity of surviving attacking ships
      let remainingCapacity = 0;
      for (const [sType, remCount] of Object.entries(combatResult.attackerRemaining)) {
        const cfg = (shipConfigJson as any)[sType];
        if (cfg && (remCount as number) > 0) {
          remainingCapacity += (cfg.capacity || 0) * (remCount as number);
        }
      }

      if (remainingCapacity > 0) {
        // Sync spaceObject resources if planet
        if (target.planet) {
          await interruptOffers(tx,target.planet.id,"Raided",true);
          await ResourceService.sync(target.planet.id, tx);
        }

        const currentTarget = await tx.spaceObject.findUnique({ where: { id: targetId } });
        if (currentTarget) {
          const totalAvail = Math.floor(
            currentTarget.titanium + currentTarget.silicate + currentTarget.isotope,
          );
          const lootAmount = Math.min(remainingCapacity, totalAvail);

          if (totalAvail > 0 && lootAmount > 0) {
            const ratio = lootAmount / totalAvail;
            lootedResources.titanium = Math.floor(currentTarget.titanium * ratio);
            lootedResources.silicate = Math.floor(currentTarget.silicate * ratio);
            lootedResources.isotope = Math.floor(currentTarget.isotope * ratio);

            // Deduct from space object
            await tx.spaceObject.update({
              where: { id: targetId },
              data: {
                titanium: Math.max(0, currentTarget.titanium - lootedResources.titanium),
                silicate: Math.max(0, currentTarget.silicate - lootedResources.silicate),
                isotope: Math.max(0, currentTarget.isotope - lootedResources.isotope),
              },
            });

            // Create FleetResource items for returning fleet
            for (const [resType, amount] of Object.entries(lootedResources)) {
              if (amount > 0) {
                await (tx as any).fleetResource.create({
                  data: {
                    fleetMovementId: id,
                    type: resType.toUpperCase(),
                    amount,
                  },
                });
              }
            }
          }
        }
      }
    }

    // 4. Send Combat Messages to All Participants
    const participantIds = new Set<string>();
    participantIds.add(userId); // Attacker
    if (target.planet?.ownerId) participantIds.add(target.planet.ownerId); // Defender planet owner
    holdingFleets.forEach((hf: any) => participantIds.add(hf.userId)); // Holding players

    for (const participantId of participantIds) {
      const isAttacker = participantId === userId;
      const title = attackerWon
        ? isAttacker
          ? `Battle Victory: ${target.name}`
          : `Defeat at ${target.name}`
        : isAttacker
          ? `Battle Defeat: ${target.name}`
          : `Defense Victorious: ${target.name}`;

      await tx.message.create({
        data: {
          senderId: "0",
          recipientId: participantId,
          title,
          body: JSON.stringify({
            type: "COMBAT_REPORT",
            targetName: target.name,
            targetX: target.x,
            targetY: target.y,
            attackerWon,
            isAttacker,
            totalAttackerOffense: combatResult.totalAttackerOffense,
            totalDefenderDefense: combatResult.totalDefenderDefense,
            attackerShipsBefore: attackerShips,
            attackerShipsAfter: combatResult.attackerRemaining,
            defenderShipsBefore: defenderShips,
            defenderShipsAfter: combatResult.defenderRemaining,
            lootedResources,
          }),
          category: MessageCategory.ATTACK,
          tags: [
            "attack",
            "combat",
            attackerWon ? "victory" : "defeat",
            ...(!isAttacker ? ["defense"] : []),
          ],
        },
      });
    }
  }

  private async handleFleetArrivalAtHome(fleet: any) {
    console.log(`Fleet ${fleet.id} arrived back at home ${fleet.originId}`);
    await prisma.$transaction(async (tx: any) => {
      const { originId, ships, resources } = fleet;
      if (originId) await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${originId} FOR UPDATE`;
      const claimed = await tx.fleetMovement.updateMany({
        where: { id: fleet.id, status: "RETURNING" },
        data: { status: "COMPLETED" },
      });
      if (!claimed.count) return;

      if (!originId || !(await tx.planet.count({ where: { id: originId, ownerId: fleet.userId } }))) {
        console.log(`  Fleet ${fleet.id} has no origin! Ships and resources lost.`);
        return;
      }

      // 0. Sync planet resources first to ensure current state is up to date
      await ResourceService.sync(originId, tx);

      // 1. Return ships to planet
      for (const ship of ships) {
        await tx.planetShip.upsert({
          where: { planetId_type: { planetId: originId, type: ship.type } },
          update: { count: { increment: ship.count } },
          create: { planetId: originId, type: ship.type, count: ship.count },
        });
      }

      // 2. Add resources to planet (respect storage capacity)
      const planet = await tx.planet.findUnique({
        where: { id: originId },
        include: { spaceObject: true },
      });

      if (planet) {

        const addition: import("../mining/rules").Ore & Record<string, number> = {
          titanium: 0,
          silicate: 0,
          isotope: 0,
        };

        const currentRes: Record<string, number> = {
          titanium: planet.spaceObject.titanium,
          silicate: planet.spaceObject.silicate,
          isotope: planet.spaceObject.isotope,
        };

        for (const res of resources) {
          const type = res.type.toLowerCase();
          const current = currentRes[type] || 0;
          const available = Math.max(0, storageLimit(planet,type as keyof import("../mining/rules").Ore) - current);
          const amount = Math.min(res.amount, available);
          addition[type] += amount;
          currentRes[type] += amount;
        }

        if (fleet.missionType === "MINE") await deliver(tx, fleet, addition);
        console.log(
          `  Returned resources to ${planet.name}: titanium:${addition.titanium}, silicate:${addition.silicate}, isotope:${addition.isotope}`,
        );

        await tx.spaceObject.update({
          where: { id: planet.id },
          data: {
            titanium: { increment: addition.titanium },
            silicate: { increment: addition.silicate },
            isotope: { increment: addition.isotope },
            updatedAt: new Date(),
          },
        });
      }

      console.log(`  Fleet mission ${fleet.id} COMPLETED.`);
    });
  }

  /**
   * Process conquest ticks: calculate conquest points for all active conquests
   */
  async processConquestTicks() {
    try {
      const conquestConfig = (gameConfig as any).conquest;
      const tickIntervalMs = conquestConfig.conquestTickIntervalMinutes * 60 * 1000;
      const now = new Date();

      // Find all active conquests that are due for a tick
      const activeConquests = await prisma.conquest.findMany({
        where: {
          isActive: true,
          lastTickAt: {
            lte: new Date(now.getTime() - tickIntervalMs),
          },
        },
        include: {
          spaceObject: {
            include: {
              planet: true,
              wormhole: true,
            },
          },
        },
      });

      for (const conquest of activeConquests) {
        await this.processConquestTick(conquest, now);
      }
    } catch (error) {
      console.error("Error processing conquest ticks:", error);
    }
  }

  private async processConquestTick(conquest: any, now: Date) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${conquest.spaceObjectId} FOR UPDATE`;
      const c = await tx.conquest.findFirst({
        where: { id: conquest.id, isActive: true },
        include: {
          spaceObject: {
            include: {
              planet: { include: { buildings: true } },
              incomingFleets: { where: { status: "HOLDING" }, include: { ships: true } },
            },
          },
        },
      });
      if (!c || !c.spaceObject.planet || +now - Number(c.lastTickAt) < interval * 60000) return;
      const p = c.spaceObject.planet,
        colonizing = p.ownerId === "SYSTEM",
        fleets = c.spaceObject.incomingFleets;
      const damage = colonizing
        ? 0
        : siegeDamage(p.buildings.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0);
      const units = targets(fleets.flatMap((f) => f.ships));
      const counts = units.map((s) => s.count);
      const losses = volley(units, damage);
      for (const [i, s] of units.entries())
        if (counts[i] !== s.count) {
          await tx.fleetShip.update({ where: { id: s.id }, data: { count: s.count } });
          await release(
            tx,
            fleets.find((f) => f.id === s.fleetMovementId)?.originId ?? null,
            s.type,
            counts[i] - s.count,
          );
        }
      const pop = holdingPopulation(fleets);
      const points =
        c.conquestPoints +
        conquestChange(c.conquestPointsRequired, pop, interval, colonizing, c.lastStand);
      const updated = { ...c, losses: c.losses + losses };
      if (points < -1e-8)
        return closeSiege(tx, updated, "Siege collapsed. The defender retains control.");
      if (points >= c.conquestPointsRequired - 1e-8)
        return closeSiege(tx, updated, colonizing ? "Colony established." : "Planet conquered.", true);
      await tx.conquest.update({
        where: { id: c.id },
        data: {
          conquestPoints: Math.max(0, points),
          lastTickAt: new Date(+c.lastTickAt + interval * 60000),
          losses: updated.losses,
          history: history(
            c,
            (damage ? "Defense destroyed " + losses + " ships · " : "") +
              pop +
              " strength · " +
              Math.floor((points * 100) / c.conquestPointsRequired) +
              "% control",
          ),
        },
      });
    });
  }
  private resolveTribalWarsCombat(
    attackerFleet: { type: string; count: number }[],
    defenderFleet: { type: string; count: number }[],
  ) {
    let attackFighter = 0;
    let attackBattleship = 0;

    for (const s of attackerFleet) {
      if (s.count <= 0) continue;
      const cfg = (shipConfigJson as any)[s.type];
      if (!cfg) continue;
      const off = (cfg.offense || 0) * s.count;
      if (cfg.offenseType === "BATTLESHIP") {
        attackBattleship += off;
      } else {
        attackFighter += off;
      }
    }

    const totalAttack = attackFighter + attackBattleship;

    if (totalAttack === 0) {
      const defRem: Record<string, number> = {};
      defenderFleet.forEach((s) => {
        defRem[s.type] = s.count;
      });
      return {
        attackerWon: false,
        attackerRemaining: {},
        defenderRemaining: defRem,
        totalAttackerOffense: 0,
        totalDefenderDefense: 0,
        attackerLossRatio: 1,
        defenderLossRatio: 0,
      };
    }

    let defVsFighter = 0;
    let defVsBattleship = 0;

    for (const s of defenderFleet) {
      if (s.count <= 0) continue;
      const cfg = (shipConfigJson as any)[s.type];
      if (!cfg) continue;
      defVsFighter += (cfg.defVsFighter || 0) * s.count;
      defVsBattleship += (cfg.defVsBattleship || 0) * s.count;
    }

    const fighterRatio = attackFighter / totalAttack;
    const battleshipRatio = attackBattleship / totalAttack;
    const weightedDefense = defVsFighter * fighterRatio + defVsBattleship * battleshipRatio;

    let attackerWon = false;
    let attackerLossRatio = 1;
    let defenderLossRatio = 1;

    if (totalAttack > weightedDefense) {
      attackerWon = true;
      defenderLossRatio = 1;
      attackerLossRatio = Math.min(1, Math.pow(weightedDefense / totalAttack, 1.5));
    } else if (weightedDefense > 0) {
      attackerWon = false;
      attackerLossRatio = 1;
      defenderLossRatio = Math.min(1, Math.pow(totalAttack / weightedDefense, 1.5));
    } else {
      attackerWon = true;
      defenderLossRatio = 1;
      attackerLossRatio = 0;
    }

    const attackerRemaining: Record<string, number> = {};
    attackerFleet.forEach((s) => {
      attackerRemaining[s.type] = Math.floor(s.count * (1 - attackerLossRatio));
    });

    const defenderRemaining: Record<string, number> = {};
    defenderFleet.forEach((s) => {
      defenderRemaining[s.type] = Math.floor(s.count * (1 - defenderLossRatio));
    });

    return {
      attackerWon,
      attackerRemaining,
      defenderRemaining,
      totalAttackerOffense: Math.round(totalAttack),
      totalDefenderDefense: Math.round(weightedDefense),
      attackerLossRatio,
      defenderLossRatio,
    };
  }
}

export const jobService = new JobService();
