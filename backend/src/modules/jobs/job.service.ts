import { affectsProduction } from "../resources/production";
import { advanceMining, deliver } from "../mining/mining.service";
import { resolveScan } from "../scans/scan.service";
import { lockRift } from "../rifts/events";
import { closeSiege, release, notice, history, sendHome } from "../conquest/siege";
import { interval, targets, volley, conquestChange, holdingPopulation } from "../conquest/progress";
import { QueueStatus, FleetMovementStatus, MissionType, SpaceObjectType } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { getBuildingConfig } from "../buildings/buildings.config.service";

import { getBuildingLevel } from "../buildings/buildings.service";

import { MessageCategory } from "../../generated/prisma";
import { ResourceService } from "../resources/resourc.service";
import gameConfig from "../../config/game.json";
import shipConfigJson from "../../config/ships.json";

export class JobService {
  async processCompletedBuildings() {
    try {
      // Find buildings that are 'BUILDING' and whose duration has passed
      // We process them one by one to handle any subsequent queued items properly.
      const completedQueues = await prisma.buildingQueue.findMany({
        where: {
          status: QueueStatus.BUILDING,
          finishedAt: {
            lte: new Date(),
          },
        },
      });

      for (const queueItem of completedQueues) {
        await this.completeBuildingQueue(queueItem.id);
      }
    } catch (error) {
      console.error("Error processing completed buildings:", error);
    }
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
              where: { ownerId: item.userId }, select: { id: true }, orderBy: { id: "asc" },
            });
            for (const planet of planets) await ResourceService.sync(planet.id, tx);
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
    try {
      // For ships, we process sequentially, one ship at a time based on durationSec.
      // So if quantity is 5, and 1 has finished, we need to increment completedCount and planetShip count.
      const buildingShipQueues = await prisma.shipQueue.findMany({
        where: {
          status: QueueStatus.BUILDING,
          startedAt: {
            not: null,
          },
        },
      });

      for (const queueItem of buildingShipQueues) {
        await this.checkShipQueueProgress(queueItem.id);
      }
    } catch (error) {
      console.error("Error processing running ships:", error);
    }
  }

  private async checkShipQueueProgress(queueId: string) {
    try {
      await prisma.$transaction(async (tx: any) => {
        await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=(SELECT "planetId" FROM "ShipQueue" WHERE id=${queueId}) FOR UPDATE`;
        const queueItem = await tx.shipQueue.findUnique({
          where: { id: queueId },
        });

        if (
          !queueItem ||
          queueItem.pausedAt ||
          queueItem.status !== QueueStatus.BUILDING ||
          !queueItem.startedAt
        ) {
          return;
        }

        const now = Date.now();
        const start = queueItem.startedAt.getTime();
        const elapsedSec = Math.floor((now - start) / 1000);

        if (elapsedSec >= queueItem.durationSec) {
          // A ship has finished!
          // Calculate how many ships finished (in case of long intervals)
          const shipsFinished = Math.floor(elapsedSec / queueItem.durationSec);

          let actualFinished = Math.min(shipsFinished, queueItem.quantity - queueItem.completedCount);
          if (actualFinished <= 0) return;

          // 1. Upsert PlanetShip
          await tx.planetShip.upsert({
            where: {
              planetId_type: {
                planetId: queueItem.planetId,
                type: queueItem.shipType,
              },
            },
            update: {
              count: { increment: actualFinished },
            },
            create: {
              planetId: queueItem.planetId,
              type: queueItem.shipType,
              count: actualFinished,
            },
          });

          const newCompletedCount = queueItem.completedCount + actualFinished;

          if (newCompletedCount >= queueItem.quantity) {
            // Whole queue item is done
            await tx.shipQueue.update({
              where: { id: queueId },
              data: {
                status: QueueStatus.COMPLETED,
                completedCount: newCompletedCount,
              },
            });

            // Start next pending
            const nextPending = await tx.shipQueue.findFirst({
              where: {
                planetId: queueItem.planetId,
                status: QueueStatus.PENDING,
              },
              orderBy: {
                position: "asc",
              },
            });

            if (nextPending) {
              // start exactly when the last individual ship finished to avoid losing time
              const exactCompletionTime = new Date(
                start + actualFinished * queueItem.durationSec * 1000,
              );
              await tx.shipQueue.update({
                where: { id: nextPending.id },
                data: {
                  status: QueueStatus.BUILDING,
                  startedAt: exactCompletionTime,
                },
              });
            }
          } else {
            // Still building the remaining items in this queue batch
            const exactCompletionTimeForThese = new Date(
              start + actualFinished * queueItem.durationSec * 1000,
            );
            await tx.shipQueue.update({
              where: { id: queueId },
              data: {
                completedCount: newCompletedCount,
                startedAt: exactCompletionTimeForThese,
              },
            });
          }
        }
      });
    } catch (error) {
      console.error(`Transaction failed for ship queue ${queueId}:`, error);
    }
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

  private async completeBuildingQueue(queueId: string) {
    try {
      // Use a transaction to ensure atomic updates
      await prisma.$transaction(async (tx: any) => {
        // 1. Fetch the queue item to ensure it's still BUILDING
        const queueItem = await tx.buildingQueue.findUnique({
          where: { id: queueId },
        });

        if (!queueItem || queueItem.status !== QueueStatus.BUILDING) {
          return; // Already processed
        }

        // 2. Mark this item as COMPLETED
        await tx.buildingQueue.update({
          where: { id: queueId },
          data: { status: QueueStatus.COMPLETED },
        });

        if (["TITANIUM_MINE", "SILICATE_MINE", "ISOTOPE_COLLECTOR", "STORAGE"].includes(queueItem.buildingType)) {
          await ResourceService.sync(queueItem.planetId, tx);
        }

        // 3. Upsert the PlanetBuilding level
        await tx.planetBuilding.upsert({
          where: {
            planetId_type: {
              planetId: queueItem.planetId,
              type: queueItem.buildingType,
            },
          },
          update: {
            level: queueItem.targetLevel,
          },
          create: {
            planetId: queueItem.planetId,
            type: queueItem.buildingType,
            level: queueItem.targetLevel,
          },
        });

        // 4. Update Population and Capacity if HOUSING_BLOCK
        if (queueItem.buildingType === "HOUSING_BLOCK") {
          const config = getBuildingConfig(
            "HOUSING_BLOCK",
            queueItem.targetLevel - 1,
            queueItem.targetLevel,
          );
          const capacityIncrease = config.productionIncrease || 0;
          if (capacityIncrease > 0) {
            await tx.planet.update({
              where: { id: queueItem.planetId },
              data: {
                populationCapacity: { increment: capacityIncrease },
                population: { increment: capacityIncrease },
              },
            });
          }
        }

        // 5. Update Storage Capacity if STORAGE
        if (queueItem.buildingType === "STORAGE") {
          const config = getBuildingConfig("STORAGE", queueItem.targetLevel - 1, queueItem.targetLevel);
          const capacityIncrease = config.productionIncrease || 0;
          if (capacityIncrease > 0) {
            await tx.planet.update({
              where: { id: queueItem.planetId },
              data: {
                storageCapacity: { increment: capacityIncrease },
              },
            });
          }
        }
      });
      console.log(`Successfully processed completion for queue ${queueId}`);
    } catch (error) {
      console.error(`Transaction failed for queue ${queueId}:`, error);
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
    const target = await tx.spaceObject.findUnique({
      where: { id: targetId },
      include: {
        planet: { include: { ships: true } },
        conquest: { where: { isActive: true } },
        incomingFleets: { where: { status: "HOLDING" }, include: { ships: true } },
      },
    });
    if (!target?.planet) return;
    const p = target.planet,
      c = target.conquest,
      visitors = target.incomingFleets;
    const own = p.ownerId === userId;
    if (
      (fleet.targetOwner && fleet.targetOwner !== p.ownerId) ||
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
          tags: ["attack", "combat", attackerWon ? "victory" : "defeat", ...(!isAttacker?["defense"]:[])],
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
        const capacity = planet.storageCapacity;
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
          const available = Math.max(0, capacity - current);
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
        : 10 * (p.buildings.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0);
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
