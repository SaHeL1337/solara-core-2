import { completed as recordSuccess, deferred } from "./health";
import { reportFlags } from "../messages/activity";
import { fight, reinforce, volley } from "../chronicle/archive";
import { debris } from "../frontier/pirates";
import { resolveExpedition, deliverExpedition } from "../frontier/voyages";
import { wreck, resolveSite } from "../frontier/sites";
import { protectionUntil } from "../users/protection";
import {interruptOffers} from "../market/settlement";
import { storageLimit } from "../resources/storage";
import { returnEmptyFleets } from "./returns";
import { finishShips, finishBuildings } from "./production";
import { holdings, lockHoldings, saveStocks } from "../empire/holdings";
import { affectsProduction } from "../resources/production";
import { advanceMining, deliver } from "../mining/mining.service";
import { economySnapshot, recordIntel, resolveScan } from "../scans/scan.service";
import { lockRift } from "../rifts/events";
import { closeSiege, release, notice, history, sendHome } from "../conquest/siege";
import { isNight } from "../combat/night";
import { interval, nextSiegeTick, targets, fireVolley, conquestChange, holdingPopulation, siegeDamage } from "../conquest/progress";
import { QueueStatus, FleetMovementStatus, MissionType, SpaceObjectType } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";

import { raidLoot, resolveBattle } from "../combat/engine";
import { arrivalOrder, waveDetails } from "../fleet/waves";
import { empty, materials, total } from "../mining/rules";
import { spec } from "../rifts/rules";
import { battleReports, location, participants } from "../fleet/reports";
import { ResourceService } from "../resources/resourc.service";
import { gameConfig, tech } from "../../config/balance";

export class JobService {
  async processCompletedBuildings() {
    await finishBuildings();
  }

  async processCompletedResearch() {
    try {
      const now = new Date();
      const completedQueues = await prisma.researchQueue.findMany({
        where: {
          status: QueueStatus.BUILDING,
          finishedAt: { lte: now },
        },
        include: { user: { select: { isNpc: true } } },
      });

      for (const item of completedQueues) {
        await prisma.$transaction(async (tx) => {
          // Claim the completed job once. The unlock and its receipt commit together.
          const claimed = await tx.researchQueue.deleteMany({
            where: { id: item.id, status: QueueStatus.BUILDING, finishedAt: { lte: now } },
          });
          if (!claimed.count) return;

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

          // A commander can change the goal while the lab is busy.
          await tx.user.updateMany({
            where: { id: item.userId, researchGoalId: item.nodeId },
            data: { researchGoalId: null },
          });

          if (item.user.isNpc || item.userId === "SYSTEM") return;
          const node = tech[item.nodeId as keyof typeof tech];
          const name = node?.name ?? item.nodeId;
          await tx.message.create({
            data: {
              recipientId: item.userId,
              senderId: "0",
              category: "SYSTEM",
              ...reportFlags(["progress", "research"], true),
              title: "Research complete · " + name,
              body: JSON.stringify({
                type: "RESEARCH_COMPLETE",
                nodeId: item.nodeId,
                name,
                benefits: node?.benefits,
              }),
            },
          });
        });
      }
      recordSuccess("research");
    } catch (error) {
      deferred("research");
      console.error("Error processing completed research:", error);
    }
  }

  async processCompletedShips() {
    await finishShips();
  }

  async processFleetMovements() {
    let phase: "arrivals" | "returns" = "arrivals";
    try {
      const now = new Date();
      await prisma.fleetMovement.updateMany({
        where: { OR:[{missionType: "SCAN"},{expeditionSeconds:{gt:0}}], status: "EN_ROUTE", operateAt: { lte: now } },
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
        orderBy: arrivalOrder,
        include: { ships: { orderBy: { type: "asc" } }, origin: true, target: true },
      });

      for (const fleet of arrivingFleets) {
        await this.handleFleetArrivalAtTarget(fleet);
      }

      recordSuccess("arrivals");
      // 2. Process RETURNING fleets that have arrived back home
      phase = "returns";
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
      recordSuccess("returns");
    } catch (error) {
      deferred(phase);
      console.error("Error processing fleet movements:", error);
    }
  }

  private async handleFleetArrivalAtTarget(fleet: any) {
    console.log(
      `Fleet ${fleet.id} arrived at target ${fleet.targetId} (Mission: ${fleet.missionType})`,
    );

    await prisma.$transaction(async (tx: any) => {
      const { id, missionType, targetId, ships } = fleet;
      if (missionType === "EXPLORE" && fleet.originId)
        await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${fleet.originId} FOR UPDATE`;
      if (fleet.expeditionSeconds) {
        const claimed = await tx.fleetMovement.updateMany({
          where: { id, status: { in: ["EN_ROUTE", "OPERATING"] } },
          data: { status: "RETURNING" },
        });
        if (claimed.count) await resolveExpedition(tx, fleet);
        return;
      }

      if (
        fleet.target?.type !== "WORMHOLE" &&
        ["ATTACK", "CONQUER", "HOLD", "SUPPORT", "EXPLORE"].includes(missionType)
      ) {
        if (targetId) await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${targetId} FOR UPDATE`;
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

      if (fleet.target?.type === "SITE" || (missionType === "EXPLORE" && fleet.target?.type !== "BLACK_HOLE")) {
        await resolveSite(tx,fleet);
      } else if (missionType === MissionType.MINE) {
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
    const origin = fleet.origin && location(fleet.origin);
    const cancel = (world: any, reason: string) => {
      const action = {
        ATTACK: "Raid",
        CONQUER: "Invasion",
        HOLD: "Reinforcement",
        SUPPORT: "Support",
      }[String(missionType)];
      return notice(
        tx,
        userId,
        world ?? { name: "Former target", x: fleet.targetX, y: fleet.targetY },
        action + " cancelled. " + reason + " Your fleet is returning home.",
        { ended: true, missionType, origin, ...waveDetails(id) },
      );
    };
    if (!targetId) return cancel(null, "The target is gone.");
    // Reinforcing a siege or guarding a quiet colony does not fight visitors.
    // Avoid loading every previous wing again for each new arrival.
    const needsVisitors = missionType !== "HOLD" && !(missionType === "SUPPORT" && !fleet.siegeId);
    const target = await tx.spaceObject.findUnique({
      where: { id: targetId },
      include: {
        planet: {
          include: {
            ships: { where: { count: { gt: 0 } }, orderBy: { type: "asc" } },
            buildings: {
              where: { type: { in: ["SHIELD_GENERATOR", "PLANETARY_DEFENSE"] } },
              select: { type: true, level: true },
            },
          },
        },
        conquest: { where: { isActive: true } },
        incomingFleets: needsVisitors && {
          where: { status: "HOLDING" },
          orderBy: arrivalOrder,
          include: { ships: { orderBy: { type: "asc" } } },
        },
      },
    });
    if (!target?.planet) return cancel(target, "The target is gone.");
    // Older orders could include civilian ships. Return the whole manifest
    // safely instead of treating mining or colony cargo holds as raid capacity.
    if (
      missionType === "ATTACK" &&
      fleet.ships.some(
        (s: { type: string; count: number }) => s.count > 0 && !(spec(s.type)?.offense > 0),
      )
    )
      return cancel(target, "Raids can only use military ships.");
    const p = target.planet,
      c = target.conquest,
      visitors = target.incomingFleets ?? [];
    const own = p.ownerId === userId;
    if (
      (fleet.targetOwner && fleet.targetOwner !== p.ownerId) ||
      (missionType !== "SUPPORT" && (await protectionUntil(p.ownerId, tx))) ||
      fleet.siegeId !== (c?.id ?? null) ||
      (own && missionType !== "SUPPORT") ||
      (!own && !c && missionType === "SUPPORT") ||
      (!c && missionType === "HOLD") ||
      (c && missionType === "SUPPORT" && visitors.some((f: any) => f.userId === userId))
    ) {
      return cancel(
        target,
        fleet.targetOwner && fleet.targetOwner !== p.ownerId
          ? "The planet changed hands before arrival."
          : fleet.siegeId !== (c?.id ?? null)
            ? "The siege changed before arrival."
            : "The target is no longer eligible.",
      );
    }
    if (missionType === "HOLD" || (!c && missionType === "SUPPORT")) {
      await tx.fleetMovement.update({
        where: { id },
        data: { status: "HOLDING", guardUntil: c ? null : new Date(Date.now() + 1800000) },
      });
      if (c) {
        await reinforce(tx, target, p.ownerId, c, fleet);
        const strength = holdingPopulation([fleet]);
        await tx.conquest.update({
          where: { id: c.id },
          data: {
            history: history(c, "Reinforcements arrived · +" + strength + " strength"),
          },
        });
        const { ids, ...profiles } = await participants(tx, c.initiatorId, p.ownerId, [userId]);
        for (const recipientId of ids)
          await notice(
            tx,
            recipientId,
            target,
            "Reinforcements arrived. Occupation strength increased by " + strength + ".",
            {
              ...profiles,
              missionType,
              ...waveDetails(id),
              origin: recipientId === userId ? origin : undefined,
            },
          );
      } else
        await notice(
          tx,
          userId,
          target,
          "Guard on duty for 30 minutes. Survivors will return automatically.",
          { ended: true, origin, missionType, ...waveDetails(id) },
        );
      return;
    }
    const relief = missionType === "SUPPORT";
    const opening = missionType === "CONQUER";
    // A relief fleet attacks the occupiers in orbit. The planet's batteries,
    // shields and docked ships never fight against their own relief force.
    const level = (type: string): number =>
      p.buildings.find((b: { type: string }) => b.type === type)?.level ?? 0;
    const defenseLevel = relief || p.ownerId === "SYSTEM" ? 0 : level("PLANETARY_DEFENSE");
    const shieldLevel = missionType === "ATTACK" ? level("SHIELD_GENERATOR") : 0;
    const local = relief ? [] : p.ships;
    const defenders = [
      ...local,
      ...visitors.flatMap((f: any) => f.ships.filter((s: any) => s.count > 0)),
    ];
    const attackerShips = fleet.ships.map(({ type, count }: any) => ({ type, count }));
    const before = defenders.map(({ type, count }: any) => ({ type, count }));
    const night = !relief && p.ownerId !== "SYSTEM" && isNight(+fleet.arrivalTime);
    const combatResult = resolveBattle(attackerShips, before, defenseLevel, undefined, night);
    const wreckage = await wreck(tx, target, attackerShips, before, combatResult);
    const debrisValue = wreckage ? total(debris(attackerShips, before, combatResult).stock) : 0;
    const noEscort = opening && p.ownerId !== "SYSTEM" && !combatResult.occupation;
    const draw = combatResult.draw || (combatResult.attackerWon && noEscort);
    const attackerWon = combatResult.attackerWon && !draw;
    let losses = 0,
      defLosses = 0;
    for (const [i, s] of fleet.ships.entries()) {
      // The surviving colony ship is deployed at landing, not held in orbit.
      const deployed = opening && s.type === "COLONY_SHIP";
      const remaining = deployed ? 0 : combatResult.attackerSurvivors[i];
      if (deployed) combatResult.attackerRemaining.COLONY_SHIP = 0;
      if (s.type !== "COLONY_SHIP") losses += s.count - remaining;
      if (s.count === remaining) continue;
      await release(tx, fleet.originId, s.type, s.count - remaining);
      await tx.fleetShip.update({ where: { id: s.id }, data: { count: remaining } });
      s.count = remaining;
    }
    const origins = new Map(visitors.map((v: any) => [v.id, v.originId]));
    for (const [i, s] of defenders.entries()) {
      const remaining = combatResult.defenderSurvivors[i];
      if (s.count === remaining) continue;
      const origin = s.planetId ?? origins.get(s.fleetMovementId);
      await release(tx, origin, s.type, s.count - remaining);
      defLosses += s.count - remaining;
      await (s.planetId ? tx.planetShip : tx.fleetShip).update({
        where: { id: s.id },
        data: { count: remaining },
      });
      s.count = remaining;
    }
    if (!relief)
      for (const v of visitors) if (!v.ships.some((s: any) => s.count)) await sendHome(tx, v);
    const battle = {
      attackerWon,
      draw,
      combatResult,
      attackerShips,
      defenderShips: before,
      defenseLevel: relief ? undefined : defenseLevel,
      shieldLevel: missionType === "ATTACK" ? shieldLevel : undefined,
    };
    if (relief) {
      await fight(tx, target, p.ownerId, fleet, attackerShips, before, combatResult, { siege: c, draw, debris: debrisValue });
      const message = attackerWon
        ? "Siege broken. Survivors are returning."
        : draw
          ? "Both fleets were destroyed. The siege ended and the defender retains control."
          : "Relief repelled. " + defLosses + " occupying ships destroyed.";
      const updated = { ...c, losses: c.losses + defLosses };
      if (attackerWon || draw) await closeSiege(tx, updated, message, "relieved");
      else
        await tx.conquest.update({
          where: { id: c.id },
          data: { history: history(c, message), losses: updated.losses },
        });
      return battleReports(tx, fleet, target, { ...battle, message });
    }
    if (opening) {
      if (!attackerWon) {
        await fight(tx, target, p.ownerId, fleet, attackerShips, before, combatResult, { draw, debris: debrisValue });
        return battleReports(tx, fleet, target, {
          ...battle,
          message: "The Colony Ship and all escorts were destroyed. No siege began.",
        });
      }
      const colonizing = p.ownerId === "SYSTEM";
      const lastStand =
        !colonizing && (await tx.planet.count({ where: { ownerId: p.ownerId } })) === 1;
      await tx.conquest.deleteMany({ where: { spaceObjectId: targetId, isActive: false } });
      const message =
        (colonizing ? "Settlement started" : "Siege started") +
        ". Colony Ship consumed. " +
        losses +
        " escorts lost. " +
        defLosses +
        " defenders lost.";
      await interruptOffers(tx, targetId, "Siege began");
      const siege = await tx.conquest.create({
        data: {
          spaceObjectId: targetId,
          initiatorId: userId,
          conquestPointsRequired: gameConfig.conquest.conquestPointsRequired,
          defenseCarry: 0,
          lastTickAt: fleet.arrivalTime,
          lastStand,
          losses,
          history: history({ history: [] }, message),
        },
      });
      await tx.fleetMovement.update({
        where: { id },
        data: { status: "HOLDING", siegeId: siege.id },
      });
      await tx.shipQueue.updateMany({
        where: { planetId: targetId, status: "BUILDING" },
        data: { pausedAt: new Date() },
      });
      await fight(tx, target, p.ownerId, fleet, attackerShips, before, combatResult, { siege, debris: debrisValue });
      if (colonizing && !before.length)
        return notice(tx, userId, target, message, { origin, missionType });
      const snapshot = economySnapshot(await ResourceService.sync(targetId, tx));
      await recordIntel(tx, userId, targetId, p.ownerId, snapshot, new Date());
      return battleReports(tx, fleet, target, { ...battle, message });
    }
    let lootedResources = empty();
    if (attackerWon) {
      if (combatResult.cargo > 0) await interruptOffers(tx, targetId, "Raided", true);
      const planet = await ResourceService.sync(targetId, tx);
      if (combatResult.cargo > 0)
        lootedResources = raidLoot(planet.spaceObject, combatResult.cargo, shieldLevel);
      if (total(lootedResources) > 0) {
        planet.spaceObject = await tx.spaceObject.update({
          where: { id: targetId },
          data: {
            titanium: { decrement: lootedResources.titanium },
            silicate: { decrement: lootedResources.silicate },
            isotope: { decrement: lootedResources.isotope },
          },
        });
        await tx.fleetResource.createMany({
          data: materials
            .filter((k) => lootedResources[k] > 0)
            .map((k) => ({
              fleetMovementId: id,
              type: k.toUpperCase(),
              amount: lootedResources[k],
            })),
        });
      }
      await recordIntel(tx, userId, targetId, p.ownerId, economySnapshot(planet), new Date());
    }
    await fight(tx, target, p.ownerId, fleet, attackerShips, before, combatResult, { loot: lootedResources, debris: debrisValue });
    await battleReports(tx, fleet, target, { ...battle, lootedResources });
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

      if (
        !originId ||
        !(await tx.planet.count({ where: { id: originId, ownerId: fleet.userId } }))
      ) {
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

        const lost = { ...addition } as Record<string, number>;
        for (const res of resources) {
          const type = res.type.toLowerCase();
          const current = currentRes[type] || 0;
          const available = Math.max(
            0,
            storageLimit(planet, type as keyof import("../mining/rules").Ore) - current,
          );
          const amount = Math.min(res.amount, available);
          addition[type] += amount;
          lost[type] += res.amount - amount;
          currentRes[type] += amount;
        }

        if (fleet.missionType === "ATTACK" && Object.values(lost).some((n) => n > 0)) {
          const target =
            fleet.targetId &&
            (await tx.spaceObject.findUnique({
              where: { id: fleet.targetId },
              select: { id: true, name: true, x: true, y: true },
            }));
          await tx.message.create({
            data: {
              recipientId: fleet.userId,
              senderId: "0",
              title: "Raid cargo overflow · " + planet.spaceObject.name,
              category: "ATTACK",
              tags: ["attack", "combat"],
              body: JSON.stringify({
                type: "RAID_RETURN",
                origin: target ?? { name: "Former target", x: fleet.targetX, y: fleet.targetY },
                target: location(planet.spaceObject),
                message:
                  "There was not enough storage when your fleet returned. Excess loot was lost.",
                received: addition,
                lost,
              }),
            },
          });
        }
        if (fleet.expeditionSeconds) await deliverExpedition(tx,fleet,planet.spaceObject,addition,lost);
        if (fleet.missionType === "MINE") await deliver(tx, fleet, addition, planet.spaceObject);
        console.log(
          `  Returned resources to ${planet.spaceObject.name}: titanium:${addition.titanium}, silicate:${addition.silicate}, isotope:${addition.isotope}`,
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
        const neutral = conquest.spaceObject.planet?.ownerId === "SYSTEM";
        if ((!neutral && isNight(+now)) || nextSiegeTick(conquest.lastTickAt, neutral) > +now) continue;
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
              incomingFleets: {
                where: { status: "HOLDING" },
                orderBy: arrivalOrder,
                include: { ships: { orderBy: { type: "asc" } } },
              },
            },
          },
        },
      });
      if (!c || !c.spaceObject.planet) return;
      const p = c.spaceObject.planet,
        colonizing = p.ownerId === "SYSTEM",
        fleets = c.spaceObject.incomingFleets;
      const due = nextSiegeTick(c.lastTickAt, colonizing);
      if ((!colonizing && isNight(+now)) || due > +now) return;
      const damage = colonizing
        ? 0
        : siegeDamage(p.buildings.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0);
      const units = targets(fleets.flatMap((f) => f.ships));
      const counts = units.map((s) => s.count);
      const hit = fireVolley(units, damage + c.defenseCarry);
      const losses = hit.losses;
      if (losses) await volley(tx, c.spaceObject, p.ownerId, c, counts, units);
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
        return closeSiege(
          tx,
          updated,
          colonizing ? "Colony established." : "Planet conquered.",
          "captured",
        );
      await tx.conquest.update({
        where: { id: c.id },
        data: {
          conquestPoints: Math.max(0, points),
          defenseCarry: hit.remainder,
          lastTickAt: new Date(due),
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
}

export const jobService = new JobService();
