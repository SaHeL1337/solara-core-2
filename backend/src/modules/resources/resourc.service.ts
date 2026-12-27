import { prisma } from "../../lib/prisma";
import { planetProduction, productionOwner } from "./production";

export class ResourceService {
  /**
   * Synchronizes planet resources based on time elapsed.
   * This should be called before ANY action that costs or checks resources.
   */
  static async sync(planetId: string, tx?: any) {
    const syncLogic = async (transaction: any) => {
      await transaction.$queryRaw`SELECT id FROM "SpaceObject" WHERE id=${planetId} FOR UPDATE`;
      // 1. Fetch planet with building levels and its space object
      const {owner, ...planet} = await transaction.planet.findUniqueOrThrow({
        where: { id: planetId },
        include: {
          buildings: true,
          owner: productionOwner,
          spaceObject: true,
        },
      });

      if (!planet.spaceObject) return planet;

      const now = new Date();
      const secondsElapsed =
        (now.getTime() - planet.spaceObject.updatedAt.getTime()) / 1000;

      if (secondsElapsed <= 0) return planet;

      const rates = planetProduction(planet.buildings, owner).production;
      const titaniumRate = rates.titanium / 3600;
      const silicateRate = rates.silicate / 3600;
      const isotopeRate = rates.isotope / 3600;

      const currentTit = planet.spaceObject.titanium;
      const currentSil = planet.spaceObject.silicate;
      const currentIso = planet.spaceObject.isotope;
      const cap = planet.storageCapacity;

      const newTitanium = currentTit >= cap ? currentTit : Math.min(currentTit + titaniumRate * secondsElapsed, cap);
      const newSilicate = currentSil >= cap ? currentSil : Math.min(currentSil + silicateRate * secondsElapsed, cap);
      const newIsotope = currentIso >= cap ? currentIso : Math.min(currentIso + isotopeRate * secondsElapsed, cap);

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

    if (tx) {
      return await syncLogic(tx);
    } else {
      return await prisma.$transaction(syncLogic);
    }
  }
}
