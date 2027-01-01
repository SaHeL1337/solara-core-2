import { analyze } from "../mining/rules";
import { claimName, NameError, validName } from "./names";
import { protectionUntil } from "./protection";
import type { CommandTx } from "../../lib/command";
import { tradingActivity } from "../freight/activity";
import { projectedStock } from "../resources/storage";
import { PREDEFINED_TEMPLATES } from "../templates/templates.service";
import { createHash } from "node:crypto";
import { licenses } from "../empire/licenses";
import { planetProduction } from "../resources/production";
import { conquestPercent } from "../conquest/progress";
import { prisma } from "../../lib/prisma";

import { createSector, lockGalaxy } from "../map/sector.service";
import { gameConfig } from "../../config/balance";

export const createUser = (id: string) =>
  prisma.$transaction((tx) => register(tx, id), { timeout: 30000 });

export async function register(tx: CommandTx, id: string) {
  await lockGalaxy(tx);
  await tx.user.upsert({
    where: { id: "SYSTEM" },
    update: {},
    create: { id: "SYSTEM", flux: 0 },
  });
  const user = await tx.user.upsert({
    where: { id },
    update: {},
    create: { id, flux: gameConfig.newPlayerSetup.flux },
  });
  if (!user.isDefeated && !(await tx.planet.findFirst({ where: { ownerId: id } })))
    await createSector(tx, id);
  return user;
}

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

  const planning = user.researchedNodes.some(n => n.nodeId === "PLANNING");
  const planetsWithProduction = user.planets.map((planet) => {
    const { buildings, spaceObject, tags, queue, ...rest } = planet;

    // Calculate on-the-fly resources
    const now = new Date();
    const secondsElapsed = Math.max(0, (now.getTime() - spaceObject!.updatedAt.getTime()) / 1000);
    const { production: productionRates, productionBreakdown } = planetProduction(buildings, user);

    const {
      titanium: newTitanium,
      silicate: newSilicate,
      isotope: newIsotope,
    } = projectedStock(planet, spaceObject, productionRates, secondsElapsed);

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
      buildingLevels: Object.fromEntries(buildings.map((b) => [b.type, b.level])),
      production: productionRates,
      productionBreakdown,
      tags: planning ? tags : [],
      queue: queue || [],
    };
  });

  return {
    ...user,
    analysis: analyze(user.analysisStage,user.analysisPoints),
    planets: planetsWithProduction,
    graceUntil: await protectionUntil(userId),
    isSetupComplete: user.isSetupComplete,
    isDefeated: user.isDefeated,
    displayName: user.displayName,
    playerClass: user.playerClass,
    tags: planning ? user.tags : [],
    templates: planning ? user.templates : [],
  };
};

export function setupFields(displayName: string, playerClass: string) {
  const validClasses = (gameConfig as any).playerClasses || [];
  if (!validClasses.includes(playerClass)) {
    throw new NameError(`Invalid player class. Choose from: ${validClasses.join(", ")}`);
  }

  validName(displayName);
  return { displayName, playerClass, isSetupComplete: true, isDefeated: false };
}

export async function completePlayerSetup(
  userId: string,
  displayName: string,
  playerClass: string,
) {
  const fields = setupFields(displayName, playerClass);
  return prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { isNpc: true, isSetupComplete: true },
      });
      if (!user || user.isNpc || userId === "SYSTEM") throw new NameError("User not found");
      if (user.isSetupComplete)
        throw new NameError("Setup already complete. Rename your commander on your profile.");
      await claimName(tx, userId, displayName);
      if (!(await tx.planet.findFirst({ where: { ownerId: userId }, select: { id: true } }))) {
        await tx.user.update({
          where: { id: userId },
          data: { flux: gameConfig.newPlayerSetup.flux },
        });
        await createSector(tx, userId);
      }
      await tx.user.update({
        where: { id: userId },
        data: { ...fields, riftJoinedAt: new Date() },
      });
      return { success: true };
    },
    { timeout: 30000 },
  );
}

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
  const activity = planets[0]
    ? await tradingActivity(userId, planets[0].id, planets[0].buildingLevels.TRADING_HUB ?? 0)
    : null;
  const planning = user.researchedNodes.some(n => n.nodeId === "PLANNING");
  const plans = planning ? [...PREDEFINED_TEMPLATES, ...templates] : [];
  const key = createHash("sha256")
    .update(JSON.stringify([directory, user.tags, plans]))
    .digest("hex");
  return {
    ...user,
    licenses: capacity,
    active: planets[0] ? { ...planets[0], ...activity } : null,
    version: key,
    templates: version === key ? undefined : plans,
    planets:
      version === key
        ? undefined
        : directory.map(({ spaceObject, tags, ...p }) => ({
            ...p,
            ...spaceObject,
            tagIds: planning ? tags.map((t) => t.id) : [],
          })),
  };
}
