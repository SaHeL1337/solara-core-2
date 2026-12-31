import { rules, ships } from "../../config/balance";
import type { Prisma } from "../../generated/prisma";
import { getBuildingConfig } from "../buildings/buildings.config.service";

type Building = { type: string; level: number };
type Hull = { type: string; count: number };
type Assets = {
  buildings?: Building[];
  ships?: Hull[];
  queue?: { buildingType: string; targetLevel: number }[];
  shipQueue?: { shipType: string; quantity: number; completedCount: number }[];
};

const housing = "HOUSING_BLOCK";
const costs = new Map<string, number>();
function workers(type: string, level: number) {
  const key = type + "/" + level;
  if (!costs.has(key)) costs.set(key, getBuildingConfig(type, level - 1, level).cost.population);
  return costs.get(key)!;
}

function crew(type: string, count: number) {
  const hull = ships[type as keyof typeof ships];
  if (!hull || count < 0) throw Error("Invalid ship inventory");
  return hull.cost.population * count;
}

// Crew is reserved when an order is paid for. Housing becomes usable only
// after completion. Ships in flight still occupy their original housing.
export function populationFor(assets: Assets, neutral = false) {
  let used = 0;
  let level = 0;
  for (const b of assets.buildings ?? []) {
    if (b.type === housing) level = b.level;
    for (let i = 1; i <= b.level; i++) used += workers(b.type, i);
  }
  for (const q of assets.queue ?? []) used += workers(q.buildingType, q.targetLevel);
  for (const h of assets.ships ?? []) used += crew(h.type, h.count);
  for (const q of assets.shipQueue ?? []) used += crew(q.shipType, q.quantity - q.completedCount);

  const initial = level;
  let block = getBuildingConfig(housing, level, level);
  // Random neutral garrisons can outgrow their rolled housing. Supply the
  // minimum real building levels required to preserve the existing assets.
  while (neutral && used > rules.startingCapacity + block.production && level < block.maxLevel) {
    level++;
    used += workers(housing, level);
    block = getBuildingConfig(housing, level, level);
  }
  const populationCapacity = rules.startingCapacity + block.production;
  if (used > populationCapacity) throw Error("Insufficient housing for existing assets");
  return {
    population: populationCapacity - used,
    populationCapacity,
    housingLevel: level > initial ? level : undefined,
  };
}

export function neutralWorld(buildings: Building[] = [], ships: Hull[] = []) {
  const { housingLevel, ...population } = populationFor({ buildings, ships }, true);
  return {
    ...population,
    buildings: housingLevel
      ? [...buildings.filter((b) => b.type !== housing), { type: housing, level: housingLevel }]
      : buildings,
  };
}

// Read the assets after fleet losses, cancellations and ownership changes.
// Callers hold the planet lock when applying repairs.
export async function reconcilePopulation(
  tx: Prisma.TransactionClient,
  ids: string[],
  apply: boolean,
) {
  const planets = await tx.planet.findMany({
    where: { id: { in: ids } },
    include: {
      buildings: true,
      ships: true,
      queue: { where: { status: { not: "COMPLETED" } } },
      shipQueue: { where: { status: { not: "COMPLETED" } } },
      spaceObject: {
        select: {
          outgoingFleets: {
            where: { status: { not: "COMPLETED" } },
            select: { userId: true, ships: true },
          },
        },
      },
    },
  });
  const result = { neutral: 0, owned: 0, housing: 0 };
  for (const p of planets) {
    const neutral = p.ownerId === "SYSTEM";
    const away = p.spaceObject.outgoingFleets.flatMap((f) =>
      f.userId === p.ownerId ? f.ships : [],
    );
    const { housingLevel, ...data } = populationFor(
      { ...p, ships: [...p.ships, ...away] },
      neutral,
    );
    if (
      !housingLevel &&
      p.population === data.population &&
      p.populationCapacity === data.populationCapacity
    )
      continue;
    if (housingLevel) result.housing++;
    result[neutral ? "neutral" : "owned"]++;
    if (!apply) continue;
    if (housingLevel) {
      const key = { planetId: p.id, type: housing };
      await tx.planetBuilding.upsert({
        where: { planetId_type: key },
        create: { ...key, level: housingLevel },
        update: { level: housingLevel },
      });
    }
    await tx.planet.update({ where: { id: p.id }, data });
  }
  return result;
}
