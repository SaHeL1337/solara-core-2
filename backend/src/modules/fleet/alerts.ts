import { prisma } from "../../lib/prisma";
import { conquestService } from "../conquest/conquest.service";
import { defensePower } from "../rifts/rules";
import { fleetService } from "./fleet.service";

async function incomingRaids(userId: string) {
  const raids = await prisma.riftRaid.findMany({
    where: { ownerId: userId, result: null },
    orderBy: { arrivesAt: "asc" },
  });
  if (!raids.length) return [];
  const planets = await prisma.planet.findMany({
    where: { ownerId: userId, id: { in: raids.map((r) => r.targetId) } },
    select: {
      spaceObject: { select: { id: true, name: true, x: true, y: true } },
      ships: true,
      buildings: { where: { type: "PLANETARY_DEFENSE" } },
    },
  });
  return raids.flatMap(({ id, wormholeId, targetId, arrivesAt, strength }) => {
    const planet = planets.find((p) => p.spaceObject.id === targetId);
    return planet
      ? [
          {
            id,
            wormholeId,
            arrivesAt,
            strength,
            target: planet.spaceObject,
            defense: defensePower(planet.ships, planet.buildings[0]?.level ?? 0),
          },
        ]
      : [];
  });
}
export async function defenseAlerts(userId: string) {
  const [conquests, incoming, raids, recent] = await Promise.all([
    conquestService.getActiveConquests(userId),
    fleetService.incoming(userId),
    incomingRaids(userId),
    prisma.message.findFirst({
      where: {
        recipientId: userId,
        isRead: false,
        tags: { has: "defense" },
        createdAt: { gte: new Date(Date.now() - 15 * 60000) },
      },
      orderBy: { createdAt: "desc" },
      select: { title: true, createdAt: true },
    }),
  ]);
  return {
    serverTime: new Date(),
    recent,
    sieges: conquests.filter((c) => c.ownerId === userId),
    operations: conquests.filter((c) => c.ownerId !== userId),
    incoming,
    raids,
  };
}
