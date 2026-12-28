import { PREDEFINED_TEMPLATES } from "../templates/templates.service";
import { createHash } from "node:crypto";
import { licenses } from "../empire/licenses";
import { planetProduction } from "../resources/production";
import { conquestPercent } from "../conquest/progress";
import { prisma } from "../../lib/prisma";

import { createSector, lockGalaxy } from "../map/sector.service";
import { gameConfig } from "../../config/balance";

export const createUser = (id: string) =>
  prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      await tx.user.upsert({ where: { id: "SYSTEM" }, update: {}, create: { id: "SYSTEM", flux: 0 } });
      const user = await tx.user.upsert({
        where: { id },
        update: {},
        create: { id, flux: gameConfig.newPlayerSetup.flux },
      });
      if (!user.isDefeated && !(await tx.planet.findFirst({ where: { ownerId: id } })))
        await createSector(tx, id);
      return user;
    },
    { timeout: 30000 },
  );

// Full snapshots remain available to internal simulations. The browser asks for
// only its active planet and a lightweight, versioned navigation directory.
export const getUserState = async (userId: string, focus?: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      researchedNodes: { select: { nodeId: true } },
      planets: {
        ...(focus === undefined ? {} : { where: { id: focus }, take: 1 }),
        include: {
          buildings: true,
          spaceObject: {
            include: {
              conquest: {
                where: { isActive: true },
                select: {
                  isActive: true,
                  conquestPoints: true,
                  conquestPointsRequired: true,
                  initiatorId: true,
                },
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

    const newTitanium =
      currentTit >= cap
        ? currentTit
        : Math.min(currentTit + (productionRates.titanium / 3600) * secondsElapsed, cap);
    const newSilicate =
      currentSil >= cap
        ? currentSil
        : Math.min(currentSil + (productionRates.silicate / 3600) * secondsElapsed, cap);
    const newIsotope =
      currentIso >= cap
        ? currentIso
        : Math.min(currentIso + (productionRates.isotope / 3600) * secondsElapsed, cap);

    return {
      ...rest,
      ...spaceObject,
      conquest: spaceObject?.conquest && {
        ...spaceObject.conquest,
        progress: conquestPercent(
          spaceObject.conquest.conquestPoints,
          spaceObject.conquest.conquestPointsRequired,
        ),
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

export const completePlayerSetup = async (userId: string, displayName: string, playerClass: string) => {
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

export const resetDefeatedPlayer = (userId: string) =>
  prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      if (await tx.planet.findFirst({ where: { ownerId: userId } })) return;
      await tx.user.update({ where: { id: userId }, data: { flux: gameConfig.newPlayerSetup.flux } });
      await createSector(tx, userId);
    },
    { timeout: 30000 },
  );

export async function playerState(userId: string, requested: string, version: string) {
  const [directory, capacity] = await Promise.all([
    prisma.planet.findMany({
      where: { ownerId: userId },
      orderBy: { id: "asc" },
      select: {
        id: true,
        spaceObject: { select: { name: true, x: true, y: true } },
        tags: { where: { userId }, orderBy: { id: "asc" }, select: { id: true } },
      },
    }),
    licenses(userId).catch(async (e) => {
      if (await prisma.user.count({ where: { id: userId } })) throw e;
      return null;
    }),
  ]);
  if (!capacity) return null;
  const active = directory.find((p) => p.id === requested) ?? directory[0];
  const snapshot = await getUserState(userId, active?.id ?? "");
  if (!snapshot) return null;
  const { planets, templates, ...user } = snapshot;
  const shipments = active ? await prisma.freight.count({
    where: { userId, dueAt: { not: null }, OR: [{ originId: active.id }, { destinationId: active.id }] },
  }) : 0;
  const key = createHash("sha256")
    .update(JSON.stringify([directory, user.tags, PREDEFINED_TEMPLATES, templates]))
    .digest("hex");
  return {
    ...user,
    licenses: capacity,
    active: planets[0] ? { ...planets[0], shipments } : null,
    version: key,
    templates: version === key ? undefined : [...PREDEFINED_TEMPLATES, ...templates],
    planets:
      version === key
        ? undefined
        : directory.map(({ spaceObject, tags, ...p }) => ({
            ...p,
            ...spaceObject,
            tagIds: tags.map((t) => t.id),
          })),
  };
}
