import { riftLabel } from "../rifts/labels";
import { isNight } from "../combat/night";
import { arrivals } from "../resources/arrivals";
import { forecast as riftForecast } from "../rifts/planner";
import { profileKey } from "../users/names";
import { validateSite } from "../frontier/sites";
import { visibleTo } from "../frontier/visibility";
import { planExpedition } from "../frontier/voyages";
import { reinforced } from "../frontier/encounters";
import { checkProtection } from "../users/protection";
import { command, type CommandTx } from "../../lib/command";
import { licenses } from "../empire/licenses";
import { holdingPopulation, minimum } from "../conquest/progress";
import { miningOrder } from "../mining/mining.service";
import { isMode, modes } from "../scans/rules";
import { spec } from "../rifts/rules";
import { lockRift } from "../rifts/events";
import { prisma } from "../../lib/prisma";
import { MissionType, FleetMovementStatus, SpaceObjectType } from "../../generated/prisma";
import { getShipConfig } from "../ships/ships.config.service";
import { getBuildingLevel } from "../buildings/buildings.service";
import { arrivalOrder, waveDetails } from "./waves";

export class FleetService {
  async dispatchFleet(
    userId: string,
    originId: string,
    targetId: string,
    missionType: MissionType,
    ships: Record<string, number>,
    scanMode: unknown = "STANDARD",
    expectedSiege?: string | null,
    outer?: CommandTx,
    expectedOutpost?:string,
    expeditionMode?:unknown, expectedCondition?:unknown,
    expectedCommander?: string,
    riftLossLimit?: number,
    expectedNight?: boolean,
  ) {
    return command(outer, async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${originId} FOR UPDATE`;
      // 1. Validate origin (must be a planet owned by user)
      const originPlanet = await tx.planet.findFirst({
        where: { id: originId, ownerId: userId },
        include: { spaceObject: true },
      });

      if (!originPlanet) {
        throw new Error("Origin planet not found or not owned by user");
      }

      // 2. Validate target
      const targetObject = await tx.spaceObject.findUnique({
        where: { id: targetId, ...visibleTo(userId) },
        include: {
          planet: true,
          wormhole: true,
          conquest: { where: { isActive: true } },
        },
      });

      if (!targetObject) {
        throw new Error("Target space object not found");
      }

      if (targetObject.type === SpaceObjectType.STAR) {
        throw new Error("Stars cannot receive fleet missions");
      }

      if ((missionType === "MINE") !== (targetObject.type === "ASTEROID"))
        throw new Error("Mining missions require an asteroid.");
      const { expiresAt, depletion, ...mining } =
        missionType === "MINE"
          ? await miningOrder(tx, targetId, userId, ships)
          : { expiresAt: null, depletion: null };
      let scanSeconds = 0;
      if (missionType === "SCAN") {
        if (!targetObject.planet || targetObject.planet.ownerId === userId)
          throw new Error("Choose a planet outside your empire.");
        if (
          !isMode(scanMode) ||
          Object.keys(ships).length !== 1 ||
          !Number.isSafeInteger(ships.SCANNER) ||
          ships.SCANNER < 1
        )
          throw new Error("Select a scan mode and a positive number of probes.");
        scanSeconds = modes[scanMode].seconds;
        // Serialize simultaneous orders from different planets of the same commander.
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
        if (
          await tx.fleetMovement.findFirst({
            where: {
              userId,
              targetId,
              missionType: "SCAN",
              status: { in: ["EN_ROUTE", "OPERATING"] },
            },
          })
        )
          throw new Error("A scan of this planet is already in progress.");
      }
      if (targetObject.type === SpaceObjectType.WORMHOLE) {
        const rift = await lockRift(tx, targetId);
        if (!rift || rift.isClosed) throw new Error("This rift is closed.");
        if (missionType !== "HOLD") throw new Error("Use Join operation to close a rift.");
        const entries = Object.entries(ships);
        if (
          !entries.some(([, n]) => n > 0) ||
          entries.some(
            ([type, n]) =>
              !Number.isSafeInteger(n) || n < 0 || (n > 0 && !(spec(type)?.offense > 0)),
          )
        )
          throw new Error("Send military ships with attack strength.");
        // Recheck manual previews and delayed bot decisions while holding the same
        // lock as recalls. Never silently launch into a newly lethal encounter.
        if (riftLossLimit !== undefined) {
          const entries = await tx.riftContribution.findMany({ where: { wormholeId: targetId } });
          const fleets = await tx.fleetMovement.findMany({
            where: { targetId, status: { in: ["HOLDING", "EN_ROUTE"] } },
            include: { ships: true },
          });
          const ly = Math.hypot(
            targetObject.x - originPlanet.spaceObject.x,
            targetObject.y - originPlanet.spaceObject.y,
          );
          const plan = riftForecast({ rift, entries, fleets }, userId, ly, Date.now(), ships);
          if (!Number.isSafeInteger(riftLossLimit) || plan.late || plan.cost > riftLossLimit)
            throw new Error("Rift conditions changed. Recalculate before sending.");
        }
      }
      const owner = targetObject.planet?.ownerId;
      if (expectedCommander !== undefined &&
          (!owner || expectedCommander !== (owner === "SYSTEM" ? "SYSTEM" : profileKey(owner))))
        throw new Error("Ownership changed. Review your target.");
      const siege = targetObject.conquest;
      if (originId === targetId) throw new Error("Choose another launch planet.");
      const units = Object.entries(ships)
        .filter(([, n]) => n > 0)
        .map(([type, count]) => ({ type, count }));
      if (Object.values(ships).some((n) => !Number.isSafeInteger(n) || n < 0))
        throw new Error("Invalid ship quantity.");
      await validateSite(tx,userId,targetObject,missionType,units);
      const voyage=missionType==="EXPLORE" && targetObject.type==="BLACK_HOLE"
        ? await planExpedition(tx,userId,originId,targetId,units,expeditionMode,expectedCondition) : undefined;
      const workSeconds=scanSeconds+(voyage?.expeditionSeconds??0);
      if (targetObject.type !== "SITE" &&
        ["ATTACK", "CONQUER", "HOLD", "SUPPORT"].includes(missionType) &&
        !targetObject.wormhole
      ) {
        if (!owner) throw new Error("Choose a planet.");
        if (expectedSiege !== undefined && expectedSiege !== (siege?.id ?? null))
          throw new Error("Siege changed. Refresh your orders.");
        if (missionType === "SUPPORT") {
          if (!siege && owner !== userId) throw new Error("Only your own planets can be guarded.");
          if (
            siege &&
            (siege.initiatorId === userId ||
              (await tx.fleetMovement.count({ where: { targetId, userId, status: "HOLDING" } })))
          )
            throw new Error("You are fighting for the attacker.");
        } else {
          if (owner === userId) throw new Error("Use defense to help your own planet.");
          if ((missionType === "HOLD") !== !!siege)
            throw new Error("Only reinforce or break an active siege.");
        }
        if (
          units.some(
            (s) =>
              !(spec(s.type)?.offense > 0) &&
              !(missionType === "CONQUER" && s.type === "COLONY_SHIP"),
          )
        )
          throw new Error("Choose military ships only.");
        if (missionType === "CONQUER") {
          if (ships.COLONY_SHIP !== 1) throw new Error("Send exactly one Colony Ship.");
          if (owner !== "SYSTEM" && holdingPopulation([{ ships: units }]) < minimum)
            throw new Error("Send at least 10 military strength.");
          await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
          if (!(await licenses(userId, tx)).free)
            throw new Error(
              "No free colony license. Purchase one in Empire or wait for a reservation to clear.",
            );
        }
      }

      await checkProtection(tx, userId, targetId, owner, missionType);
      // 3. Check inventory and calculate fleet speed
      const deductions: { id: string; quantity: number }[] = [];
      let minSpeed = Infinity;

      const shipyardLevel = await getBuildingLevel(originId, "SHIPYARD");

      for (const [shipType, quantity] of Object.entries(ships)) {
        if (quantity <= 0) continue;

        const planetShip = await tx.planetShip.findUnique({
          where: { planetId_type: { planetId: originId, type: shipType } },
        });

        if (!planetShip || planetShip.count < quantity) {
          throw new Error(`Not enough ships of type ${shipType}`);
        }

        deductions.push({ id: planetShip.id, quantity });

        // Raid capacity is determined by the ships that survive combat.
        const config = getShipConfig(shipType, shipyardLevel);
        if (config.distancePerSecond < minSpeed) {
          minSpeed = config.distancePerSecond;
        }
      }

      if (minSpeed === Infinity) {
        throw new Error("No ships selected for dispatch");
      }

      // 4. Calculate travel time
      const dx = targetObject.x - originPlanet.spaceObject.x;
      const dy = targetObject.y - originPlanet.spaceObject.y;
      const distance = Math.hypot(dx, dy);
      const travelTimeSec = Math.ceil(distance / minSpeed);

      const startTime = new Date();
      const arrivalTime = new Date(startTime.getTime() + (travelTimeSec + workSeconds) * 1000);
      if (expectedNight !== undefined && owner && owner !== "SYSTEM" &&
          (missionType === "ATTACK" || missionType === "CONQUER") &&
          expectedNight !== isNight(+arrivalTime))
        throw new Error("Night defense changed at arrival. Review the new estimate before launching.");
      if (targetObject.siteKind === "PIRATE" && expectedOutpost !== undefined) {
        const next=targetObject.reinforceAt && arrivalTime>=targetObject.reinforceAt ? reinforced(targetObject):undefined;
        if((next?.name??targetObject.name)!==expectedOutpost) throw Error("Pirate reinforcements changed the forecast. Review the raid.");
      }

      if (expiresAt && arrivalTime >= expiresAt)
        throw new Error("Too late · Expires before arrival");
      if (depletion !== null && +arrivalTime >= depletion)
        throw new Error("Too late · Depleted before arrival");
      if (targetObject.siteEnds && arrivalTime >= targetObject.siteEnds) throw Error("This site closes before you arrive.");
      for (const { id, quantity } of deductions) {
        await tx.planetShip.update({
          where: { id, count: { gte: quantity } },
          data: { count: { decrement: quantity } },
        });
      }
      // 5. Create FleetMovement
      const movement = await (tx as any).fleetMovement.create({
        data: {
          userId,
          originId,
          targetId,
          targetX: targetObject.x,
          targetY: targetObject.y,
          encounter: targetObject.siteKind ?? (missionType === "MINE" ? "FIELD" : null),
          encounterStage: targetObject.regionStage,
          missionType,
          siegeId: siege?.id,
          targetOwner: owner,
          ...mining,
          ...voyage,
          operateAt: workSeconds
            ? new Date(+arrivalTime - workSeconds * 1000)
            : missionType === "MINE"
              ? arrivalTime
              : null,
          scanSeconds,
          scanMode: scanSeconds ? scanMode : null,
          status: FleetMovementStatus.EN_ROUTE,
          startTime,
          arrivalTime,
          ships: {
            create: Object.entries(ships)
              .filter(([_, qty]) => qty > 0)
              .map(([type, count]) => ({ type, count })),
          },
        },
        include: {
          ships: true,
        },
      });

      return movement;
    });
  }

  async incoming(userId: string) {
    const fleets = await prisma.fleetMovement.findMany({
      where: {
        userId: { not: userId },
        targetOwner: userId,
        target: { planet: { ownerId: userId } },
        status: { in: ["EN_ROUTE", "OPERATING"] },
        missionType: { in: ["ATTACK", "CONQUER", "HOLD", "SCAN"] },
      },
      select: {
        id: true,
        arrivalTime: true,
        operateAt: true,
        missionType: true,
        siegeId: true,
        user: { select: { displayName: true } },
        target: {
          select: {
            id: true,
            name: true,
            x: true,
            y: true,
            conquest: { select: { isActive: true, id: true } },
          },
        },
      },
      orderBy: arrivalOrder,
    });
    return fleets.flatMap(({ target, user, siegeId, ...f }) => {
      if (!target) return [];
      const { conquest, ...planet } = target;
      // Stale combat orders turn back on arrival. Probes can operate during a siege.
      if (f.missionType !== "SCAN" && siegeId !== (conquest?.isActive ? conquest.id : null))
        return [];
      return [
        { ...f, ...waveDetails(f.id), target: planet, commander: f.missionType === "SCAN" ? null : user.displayName },
      ];
    });
  }
  async getMovementsForUser(userId: string) {
    const movements = await prisma.fleetMovement.findMany({
      where: {
        userId,
        status: {
          in: [
            FleetMovementStatus.EN_ROUTE,
            FleetMovementStatus.RETURNING,
            FleetMovementStatus.OPERATING,
            FleetMovementStatus.HOLDING,
          ],
        },
      },
      omit: { userId: true },
      include: {
        origin: { select: { id: true, name: true, x: true, y: true, type: true } },
        target: {
          select: { id: true, name: true, x: true, y: true, type: true, siteKind: true, siteEnds: true },
        },
        ships: { select: { type: true, count: true }, orderBy: { type: "asc" } },
        resources: { select: { type: true, amount: true }, orderBy: { type: "asc" } },
      },
      orderBy: arrivalOrder,
    });
    // Ownership can change mid-flight. Only look up commanders recorded at dispatch.
    const opponents = new Set<string>();
    for (const { missionType, targetOwner } of movements) {
      if (missionType === "ATTACK" && targetOwner && targetOwner !== "SYSTEM")
        opponents.add(targetOwner);
    }
    const [forecast, users] = await Promise.all([
      arrivals(
        userId,
        movements.flatMap((f) =>
          f.status === "RETURNING" && f.originId && f.resources.length ? [f.originId] : [],
        ),
      ),
      opponents.size
        ? prisma.user.findMany({
            where: {
              id: { in: [...opponents] },
              OR: [{ isSetupComplete: true }, { isDefeated: true }],
            },
            select: { id: true, displayName: true },
          })
        : [],
    ]);
    const profiles = new Map(
      users.map(({ id, displayName }) => [id, { key: profileKey(id), name: displayName || "Commander" }]),
    );
    return movements.map(({ expedition, target, targetOwner, ...movement }) => {
      // A rival can decode this signal while a probe is still in flight.
      // Keep the original label until the probe has earned access to the site.
      const missed = movement.encounter === "SIGNAL" && !movement.operateAt;
      const inactive =
        target?.siteKind === "SPENT" ||
        (target?.siteEnds && +target.siteEnds <= Date.now()) ||
        (missed && target?.siteKind !== "SIGNAL");
      const trip = expedition as { mode: string; condition: string } | null;
      return {
        ...movement,
        ...waveDetails(movement.id),
        overflow: forecast.warning(movement.id),
        targetOwner: targetOwner === "SYSTEM" ? "SYSTEM" : undefined,
        targetCommander:
          movement.missionType === "ATTACK" && targetOwner ? profiles.get(targetOwner) : undefined,
        target: target && {
          id: target.id,
          x: target.x,
          y: target.y,
          name: missed ? "Unknown signal" : target.type === "WORMHOLE" ? riftLabel(target.name) : target.name,
          type: missed ? "SITE" as const : target.type,
          inactive: inactive || undefined,
        },
        expedition: trip ? { mode: trip.mode, condition: trip.condition } : undefined,
      };
    });
  }
}

export const fleetService = new FleetService();
