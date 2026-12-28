import { projectedStock } from "../resources/storage";
import { planetProduction, productionOwner } from "../resources/production";
import { prisma } from "../../lib/prisma";

export const getPlanetState = async (userId: string, planetId: string) => {
  const planet = await prisma.planet.findUnique({
    where: { id: planetId, ownerId: userId },
    include: {
      buildings: true,
      owner: productionOwner,
      spaceObject: true,
      tags: true,
    },
  });

  if (!planet) return null;

  const { spaceObject, buildings, owner, tags, ...rest } = planet;

  const now = new Date();
  const secondsElapsed = Math.max(0, (now.getTime() - spaceObject!.updatedAt.getTime()) / 1000);
  const { production: productionRates, productionBreakdown } = planetProduction(buildings, owner);

  const {
    titanium: newTitanium,
    silicate: newSilicate,
    isotope: newIsotope,
  } = projectedStock(planet, spaceObject, productionRates, secondsElapsed);

  return {
    ...rest,
    ...spaceObject,
    buildings,
    titanium: newTitanium,
    silicate: newSilicate,
    isotope: newIsotope,
    production: productionRates,
    productionBreakdown,
    tags: tags || [],
  };
};
