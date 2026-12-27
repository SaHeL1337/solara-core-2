import { planetProduction, productionOwner } from "../resources/production";
import { Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { ResourceService } from "../resources/resourc.service";
import gameConfig from "../../config/game.json";

const { fluxBaseRatio: rate, fluxCapacityPerLevel, tradeDurationSeconds } = gameConfig.trading;
type Resources = typeof rate;
type Order = { planetId: string; fluxAmount: number };
const materials = Object.keys(rate) as (keyof Resources)[];

function quote(buildings: { type: string; level: number }[], stock: Resources, used: number) {
  const tradingHubLevel = buildings.find((b) => b.type === "TRADING_HUB")?.level ?? 0;
  const totalCapacity = tradingHubLevel * fluxCapacityPerLevel;
  const availableCapacity = Math.max(0, totalCapacity - used);
  const maxFlux = Math.min(
    availableCapacity,
    ...materials.map((key) => Math.floor(stock[key] / rate[key])),
  );
  return { tradingHubLevel, totalCapacity, availableCapacity, maxFlux };
}

export async function getTradingState(userId: string, planetId: string) {
  const planets = await prisma.planet.findMany({
    where: { ownerId: userId },
    select: {
      id: true,
      storageCapacity: true,
      owner: productionOwner,
      buildings: { select: { type: true, level: true } },
      spaceObject: {
        select: { name: true, titanium: true, silicate: true, isotope: true, updatedAt: true },
      },
    },
    orderBy: { id: "asc" },
  });
  const now = new Date();
  const [active, recentTrades] = await Promise.all([
    prisma.fluxTrade.findMany({
      where: { planetId: { in: planets.map((p) => p.id) }, completesAt: { gt: now } },
      select: { planetId: true, fluxGained: true, completesAt: true },
      orderBy: { completesAt: "asc" },
    }),
    prisma.fluxTrade.findMany({
      where: { planetId, userId },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        createdAt: true,
        fluxGained: true,
        titaniumSpent: true,
        silicateSpent: true,
        isotopeSpent: true,
      },
    }),
  ]);
  // Old trades stored raw resource units in capacityUsed. Flux gained works across both formats.
  const used = new Map<string, number>();
  for (const t of active) used.set(t.planetId, (used.get(t.planetId) ?? 0) + t.fluxGained);
  const hubs = planets.map((p) => {
    const body = p.spaceObject;
    const hours = Math.max(0, now.getTime() - body.updatedAt.getTime()) / 3600000;
    const production = planetProduction(p.buildings, p.owner).production;
    const planetResources = { titanium: 0, silicate: 0, isotope: 0 };
    for (const key of materials) {
      planetResources[key] = Math.floor(
        Math.max(body[key], Math.min(p.storageCapacity, body[key] + production[key] * hours)),
      );
    }
    return {
      planetId: p.id,
      name: body.name,
      planetResources,
      ...quote(p.buildings, planetResources, used.get(p.id) ?? 0),
    };
  });
  const current = hubs.find((h) => h.planetId === planetId);
  if (!current) throw new Error("Planet not found or not owned by you");
  return {
    ...current,
    costPerFlux: rate,
    tradeDurationSeconds,
    serverTime: now,
    recoveries: active.filter((t) => t.planetId === planetId),
    recentTrades,
    hubs: hubs
      .filter((h) => h.tradingHubLevel > 0)
      .map(({ planetId, name, maxFlux }) => ({ planetId, name, maxFlux })),
  };
}

// A batch is an explicit list of player-approved amounts, never a new maximum calculated on submit.
export async function exchangeFlux(userId: string, orders: Order[]) {
  if (
    !Array.isArray(orders) ||
    !orders.length ||
    orders.some(
      (o) =>
        typeof o?.planetId !== "string" ||
        !o.planetId ||
        !Number.isSafeInteger(o.fluxAmount) ||
        o.fluxAmount < 1,
    )
  ) {
    throw new Error("Choose a planet and a positive whole amount of Flux.");
  }
  const ids = orders.map((o) => o.planetId);
  if (new Set(ids).size !== ids.length) throw new Error("Choose each planet only once.");
  return prisma.$transaction(async (tx) => {
    // Serialize overlapping exchanges before reading cooldowns or synchronizing resources.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id
      WHERE p."ownerId"=${userId} AND p.id IN (${Prisma.join(ids)})
      ORDER BY p.id FOR UPDATE OF p,s`;
    if (locked.length !== orders.length) throw new Error("Planet not found or not owned by you");
    const now = new Date();
    const active = await tx.fluxTrade.groupBy({
      by: ["planetId"],
      where: { planetId: { in: ids }, completesAt: { gt: now } },
      _sum: { fluxGained: true },
    });
    const used = new Map(active.map((t) => [t.planetId, t._sum.fluxGained ?? 0]));
    let totalFluxGained = 0;
    for (const { planetId, fluxAmount } of orders) {
      const planet = await ResourceService.sync(planetId, tx);
      const hub = quote(planet.buildings, planet.spaceObject, used.get(planetId) ?? 0);
      if (!hub.tradingHubLevel) throw new Error("Build a Trading Hub on this planet first.");
      if (fluxAmount > hub.availableCapacity)
        throw new Error("Not enough hub capacity. Wait for capacity to return.");
      if (fluxAmount > hub.maxFlux)
        throw new Error("Insufficient local resources. Review the exchange.");
      const titaniumSpent = rate.titanium * fluxAmount;
      const silicateSpent = rate.silicate * fluxAmount;
      const isotopeSpent = rate.isotope * fluxAmount;
      await tx.spaceObject.update({
        where: { id: planetId },
        data: {
          titanium: { decrement: titaniumSpent },
          silicate: { decrement: silicateSpent },
          isotope: { decrement: isotopeSpent },
        },
      });
      await tx.fluxTrade.create({
        data: {
          planetId,
          userId,
          fluxGained: fluxAmount,
          titaniumSpent,
          silicateSpent,
          isotopeSpent,
          multiplier: 1,
          capacityUsed: fluxAmount,
          tradeDurationSec: tradeDurationSeconds,
          completesAt: new Date(now.getTime() + tradeDurationSeconds * 1000),
        },
      });
      totalFluxGained += fluxAmount;
    }
    const { flux } = await tx.user.update({
      where: { id: userId },
      data: { flux: { increment: totalFluxGained } },
      select: { flux: true },
    });
    return { totalFluxGained, flux };
  });
}
