import {miningOrder} from "../mining/mining.service";
import { isMode, modes } from "../scans/rules";
import { spec } from "../rifts/rules";
import { lockRift } from "../rifts/events";
import { prisma } from "../../lib/prisma";
import { MissionType, FleetMovementStatus, SpaceObjectType } from "../../generated/prisma";
import { getShipConfig } from "../ships/ships.config.service";
import { getBuildingLevel } from "../buildings/buildings.service";

export class FleetService {
  async dispatchFleet(
    userId: string,
    originId: string,
    targetId: string,
    missionType: MissionType,
    ships: Record<string, number>,
    scanMode: unknown = "STANDARD",
  ) {
    return await (prisma as any).$transaction(async (tx: any) => {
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
        where: { id: targetId },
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

      if((missionType==="MINE")!==(targetObject.type==="ASTEROID"))throw new Error("Mining missions require an asteroid.");
      const {expiresAt,...mining}=missionType==="MINE"?await miningOrder(tx,targetId,userId,ships):{expiresAt:null};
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
            where: { userId, targetId, missionType: "SCAN", status:{in:["EN_ROUTE","OPERATING"]} },
          })
        )
          throw new Error("A scan of this planet is already in progress.");
      }
      if (targetObject.type === SpaceObjectType.WORMHOLE) {
        const rift = await lockRift(tx, targetId);
        if (!rift || rift.isClosed) throw new Error("This wormhole is closed.");
        if (missionType !== "HOLD") throw new Error("Use Join operation to close a wormhole.");
        const entries = Object.entries(ships);
        if (
          !entries.some(([, n]) => n > 0) ||
          entries.some(
            ([type, n]) => !Number.isSafeInteger(n) || n < 0 || (n > 0 && !(spec(type)?.offense > 0)),
          )
        )
          throw new Error("Send military ships with attack strength.");
      }
      // 2b. Validate CONQUER mission requirements
      if (missionType === MissionType.CONQUER) {
        if (targetObject.type !== SpaceObjectType.PLANET) {
          throw new Error("Conquest missions can only target planets");
        }
        // Can't conquer own planet
        if (targetObject.planet && targetObject.planet.ownerId === userId) {
          throw new Error("You cannot conquer your own planet");
        }
        if (targetObject.type === SpaceObjectType.PLANET) {
          const hasColonyShip = Object.entries(ships).some(
            ([type, qty]) => type === "COLONY_SHIP" && (qty as number) > 0,
          );
          if (!hasColonyShip) {
            throw new Error("Conquest missions on planets require at least one Colony Ship");
          }
        }
      }

      // 2c. Validate HOLD mission
      if (missionType === MissionType.HOLD) {
        if (
          targetObject.type !== SpaceObjectType.PLANET &&
          targetObject.type !== SpaceObjectType.WORMHOLE
        ) {
          throw new Error("Hold missions can only target planets or wormholes");
        }
        if (targetObject.wormhole && targetObject.wormhole.isClosed) {
          throw new Error("This wormhole is already closed");
        }
      }

      // 2d. Validate ATTACK mission
      if (missionType === MissionType.ATTACK) {
        if (targetObject.type !== SpaceObjectType.PLANET) {
          throw new Error("Attack missions can only target planets");
        }
      }

      // 3. Deduct ships and calculate fleet speed
      let totalCapacity = 0;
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

        // Deduct ships
        await tx.planetShip.update({
          where: { id: planetShip.id, count: { gte: quantity } },
          data: { count: { decrement: quantity } },
        });

        // Get ship config for speed and capacity
        const config = getShipConfig(shipType, shipyardLevel);
        totalCapacity += config.capacity * quantity;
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
      const distance = Math.sqrt(dx * dx + dy * dy);
      const travelTimeSec = Math.ceil(distance / minSpeed);

      const startTime = new Date();
      const arrivalTime = new Date(startTime.getTime() + (travelTimeSec + scanSeconds) * 1000);

      if(expiresAt&&arrivalTime>=expiresAt)throw new Error("The belt disperses before you arrive.");
      // 5. Create FleetMovement
      const movement = await (tx as any).fleetMovement.create({
        data: {
          userId,
          originId,
          targetId,
          targetX: targetObject.x,
          targetY: targetObject.y,
          missionType,
          ...mining,
          operateAt:scanSeconds?new Date(+arrivalTime-scanSeconds*1000):missionType==="MINE"?arrivalTime:null,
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

  async getMovementsForUser(userId: string) {
    return await (prisma as any).fleetMovement.findMany({
      where: {
        userId,
        status: {
          in: [FleetMovementStatus.EN_ROUTE, FleetMovementStatus.RETURNING, FleetMovementStatus.OPERATING,FleetMovementStatus.HOLDING],
        },
      },
      include: {
        origin: true,
        target: { select: { id: true, name: true, x: true, y: true, type: true } },
        ships: true,
        resources: true,
      },
      orderBy: { arrivalTime: "asc" },
    });
  }
}

export const fleetService = new FleetService();
