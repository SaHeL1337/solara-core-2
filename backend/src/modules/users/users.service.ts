import { planetProduction } from "../resources/production";
import { conquestPercent } from "../conquest/progress";
import { prisma } from "../../lib/prisma";

import { createSector, lockGalaxy } from "../map/sector.service";
import gameConfig from "../../config/game.json";

export const createUser = (id: string) => prisma.$transaction(async tx=>{
  await lockGalaxy(tx);
  await tx.user.upsert({where:{id:"SYSTEM"},update:{},create:{id:"SYSTEM",flux:0}});
  const user=await tx.user.upsert({where:{id},update:{},create:{id,flux:gameConfig.newPlayerSetup.flux}});
  if (!user.isDefeated && !await tx.planet.findFirst({where:{ownerId:id}})) await createSector(tx,id);
  return user;
},{timeout:30000});

export const getUserState = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      researchedNodes: { select: { nodeId: true } },
      planets: {
        include: {
          buildings: true,
          spaceObject: {
            include: {
              conquest: {
                where: { isActive: true },
                select: { isActive: true, conquestPoints: true, conquestPointsRequired: true, initiatorId: true },
              },
            },
          },
          tags: true,
          queue: {
            where: {
              status: {
                in: ["PENDING", "BUILDING"],
              },
            },
            orderBy: {
              position: "asc",
            },
          },
        },
      },
      tags: true,
      templates: {
        include: { tag: true },
      },
    },
  });

  if (!user) return null;

  const planetsWithProduction = user.planets.map((planet) => {
    const { buildings, spaceObject, tags, queue, ...rest } = planet;
    
    // Calculate on-the-fly resources
    const now = new Date();
    const secondsElapsed = Math.max(0, (now.getTime() - spaceObject!.updatedAt.getTime()) / 1000);
    const { production: productionRates, productionBreakdown } = planetProduction(buildings, user);
    
    const cap = planet.storageCapacity;
    const currentTit = spaceObject!.titanium;
    const currentSil = spaceObject!.silicate;
    const currentIso = spaceObject!.isotope;

    const newTitanium = currentTit >= cap ? currentTit : Math.min(currentTit + (productionRates.titanium / 3600) * secondsElapsed, cap);
    const newSilicate = currentSil >= cap ? currentSil : Math.min(currentSil + (productionRates.silicate / 3600) * secondsElapsed, cap);
    const newIsotope = currentIso >= cap ? currentIso : Math.min(currentIso + (productionRates.isotope / 3600) * secondsElapsed, cap);

    return {
      ...rest,
      ...spaceObject,
      conquest: spaceObject?.conquest && {
        ...spaceObject.conquest,
        progress: conquestPercent(spaceObject.conquest.conquestPoints, spaceObject.conquest.conquestPointsRequired),
      },
      titanium: newTitanium,
      silicate: newSilicate,
      isotope: newIsotope,
      production: productionRates,
      productionBreakdown,
      tags: tags || [],
      queue: queue || [],
    };
  });

  return {
    ...user,
    planets: planetsWithProduction,
    isSetupComplete: user.isSetupComplete,
    isDefeated: user.isDefeated,
    displayName: user.displayName,
    playerClass: user.playerClass,
    tags: user.tags || [],
    templates: user.templates || [],
  };
};

export const completePlayerSetup = async (
  userId: string,
  displayName: string,
  playerClass: string,
) => {
  const validClasses = (gameConfig as any).playerClasses || [];
  if (!validClasses.includes(playerClass)) {
    throw new Error(`Invalid player class. Choose from: ${validClasses.join(", ")}`);
  }

  if (!displayName || displayName.trim().length < 2 || displayName.trim().length > 24) {
    throw new Error("Display name must be between 2 and 24 characters");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { planets: true },
  });

  if (!user) {
    throw new Error("User not found");
  }

  // If the user is defeated and has no planets, give them a fresh start
  if (user.isDefeated || user.planets.length === 0) {
    await resetDefeatedPlayer(userId);
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      ...(!user.isSetupComplete ? { riftJoinedAt: new Date() } : {}),
      displayName: displayName.trim(),
      playerClass,
      isSetupComplete: true,
      isDefeated: false,
    },
  });

  return { success: true };
};

export const resetDefeatedPlayer = (userId:string) => prisma.$transaction(async tx=>{
  await lockGalaxy(tx);
  if(await tx.planet.findFirst({where:{ownerId:userId}}))return;
  await tx.user.update({where:{id:userId},data:{flux:gameConfig.newPlayerSetup.flux}});
  await createSector(tx,userId);
},{timeout:30000});
