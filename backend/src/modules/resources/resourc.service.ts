import { deferred } from "../jobs/health";
import { projectedStock } from "../resources/storage";
import { prisma } from "../../lib/prisma";
import { planetProduction, productionOwner } from "./production";

export class ResourceService {
  /**
   * Synchronizes planet resources based on time elapsed.
   * This should be called before ANY action that costs or checks resources.
   */
  static async sync(planetId: string, tx?: any, at?: Date) {
    const syncLogic = async (transaction: any) => {
      await transaction.$queryRaw`SELECT id FROM "SpaceObject" WHERE id=${planetId} FOR UPDATE`;
      // 1. Fetch planet with building levels and its space object
      const { owner, ...planet } = await transaction.planet.findUniqueOrThrow({
        where: { id: planetId },
        include: {
          buildings: true,
          owner: productionOwner,
          spaceObject: true,
        },
      });

      if (!planet.spaceObject) return planet;

      const now = at ?? new Date();
      const secondsElapsed = (now.getTime() - planet.spaceObject.updatedAt.getTime()) / 1000;

      if (secondsElapsed <= 0) return planet;

      const rates = planetProduction(planet.buildings, owner).production;
      const {
        titanium: newTitanium,
        silicate: newSilicate,
        isotope: newIsotope,
      } = projectedStock(planet, planet.spaceObject, rates, secondsElapsed);

      // 3. Update the space object
      const updatedSpaceObject = await transaction.spaceObject.update({
        where: { id: planetId },
        data: {
          titanium: newTitanium,
          silicate: newSilicate,
          isotope: newIsotope,
          updatedAt: now,
        },
      });

      return {
        ...planet,
        spaceObject: updatedSpaceObject,
      };
    };

    try {
      return tx ? await syncLogic(tx) : await prisma.$transaction(syncLogic);
    } catch (error) {
      deferred("production");
      throw error;
    }
  }
}
