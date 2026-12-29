import { prisma } from "../../lib/prisma";
import { ships } from "../../config/balance";
import type { Page } from "playwright";
import { button, submit } from "./game";

// Established planets have no passive income. Any change in a stockpile
// must be explained by cargo, a purchase or combat.
export async function colony(
  id: string,
  ownerId: string,
  x: number,
  fleet: Partial<Record<keyof typeof ships, number>> = {},
  buildings: Record<string, number> = {},
) {
  await prisma.user.upsert({
    where: { id: ownerId },
    update: {},
    create: {
      id: ownerId,
      displayName: ownerId,
      isSetupComplete: true,
      playerClass: "Harvester",
      colonyLicenses: 3,
      riftJoinedAt: new Date(0),
    },
  });
  const units = Object.entries(fleet).map(([type, count]) => ({ type, count }));
  const used = units.reduce(
    (s, u) => s + ships[u.type as keyof typeof ships].cost.population * u.count,
    0,
  );
  await prisma.spaceObject.create({
    data: {
      id,
      name: id,
      x,
      y: 10,
      type: "PLANET",
      titanium: 3000,
      silicate: 3000,
      isotope: 3000,
      planet: {
        create: {
          ownerId,
          population: 1000 - used,
          populationCapacity: 1000,
          storageCapacity: 10000,
          ships: { create: units },
          buildings: {
            create: Object.entries(buildings).map(([type, level]) => ({ type, level })),
          },
        },
      },
    },
  });
}

export async function launch(page: Page, name = "Dispatch"): Promise<string> {
  const { data } = await submit(page, "fleet/dispatch", () => button(page, name).click());
  return data.id;
}
export const planet = (id: string) => prisma.planet.findUniqueOrThrow({ where: { id } });
export const movement = (id: string) => prisma.fleetMovement.findUniqueOrThrow({ where: { id } });
export async function reports(recipientId: string, tag: string) {
  const rows = await prisma.message.findMany({ where: { recipientId, tags: { has: tag } } });
  return rows.map((m) => JSON.parse(m.body));
}
