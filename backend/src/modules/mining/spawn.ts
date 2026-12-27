import { prisma } from "../../lib/prisma";
import { lockGalaxy } from "../map/sector.service";
import { deposit, idleExpiry, minute } from "./rules";

type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
// A worker-only test override keeps normal deadlines intact, including for recalls.
const seconds = Number(process.env.ASTEROID_TEST_RESPAWN_SECONDS);
export const fastRespawn = Number.isFinite(seconds) && seconds > 0;
export async function maintainFields(now = new Date()) {
  await prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      const old = await tx.asteroid.findMany({
        where: {
          OR: [
            { respawnAt: { lte: now } },
            ...(fastRespawn
              ? [{ rarity: { lt: 5 }, depletedAt: { lte: new Date(+now - seconds * 1000) } }]
              : []),
          ],
          object: { incomingFleets: { none: { status: { in: ["EN_ROUTE", "OPERATING"] } } } },
        },
        include: { object: true },
      });
      const worlds = await tx.planet.findMany({
        where: { ownerId: { not: "SYSTEM" }, owner: { isSetupComplete: true, isNpc: false } },
        select: { ownerId: true, spaceObject: { select: { systemId: true, x: true, y: true } } },
      });
      if (!old.length && !worlds.length) return;
      const objects = await tx.spaceObject.findMany({
        select: {
          id: true,
          x: true,
          y: true,
          type: true,
          systemId: true,
          asteroid: { select: { rarity: true } },
        },
      });
      const used: Point[] = [...objects];
      async function place(center: Point, systemId: string | null, belt = false) {
        for (let i = 0; i < 100; i++) {
          const angle = Math.random() * 2 * Math.PI;
          const radius = belt ? 25 + Math.random() * 18 : 11 + Math.random() * (i < 60 ? 4 : 10);
          const x = center.x + Math.round(Math.cos(angle) * radius),
            y = center.y + Math.round(Math.sin(angle) * radius * 0.8);
          if (used.some((p) => Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) < 4)) continue;
          const { name, titanium, silicate, isotope, ...meta } = deposit(Math.random, belt);
          const field = await tx.spaceObject.create({
            data: {
              name,
              x,
              y,
              type: "ASTEROID",
              systemId,
              titanium,
              silicate,
              isotope,
              asteroid: {
                create: { ...meta, expiresAt: belt ? new Date(+now + 240 * minute) : idleExpiry(now) },
              },
            },
          });
          used.push(field);
          if (belt)
            for (const recipientId of new Set(
              worlds.filter((w) => distance(w.spaceObject, field) <= 160).map((w) => w.ownerId),
            )) {
              await tx.message.create({
                data: {
                  recipientId,
                  category: "MINING",
                  senderId: "0",
                  tags: ["mining"],
                  title: "Massive asteroid belt discovered",
                  body: JSON.stringify({
                    type: "BELT",
                    x,
                    y,
                    id: field.id,
                    expiresAt: new Date(+now + 240 * minute),
                  }),
                },
              });
            }
          return true;
        }
        return false;
      }
      for (const a of old) {
        const star = objects.find((o) => o.id === a.object.systemId);
        if (a.rarity === 5 || (await place(star ?? a.object, star?.id ?? null)))
          await tx.spaceObject.delete({ where: { id: a.id } });
      }
      const belts: Point[] = objects.filter(
        (o) => o.asteroid?.rarity === 5 && !old.some((r) => r.id === o.id),
      );
      const settled = new Set(worlds.map((w) => w.spaceObject.systemId));
      for (const star of objects.filter((o) => o.type === "STAR" && settled.has(o.id))) {
        const owners = new Set(
          worlds.filter((w) => w.spaceObject.systemId === star.id).map((w) => w.ownerId),
        );
        const slots = Math.min(6, 2 + owners.size);
        const count = objects.filter((o) => o.type === "ASTEROID" && o.systemId === star.id).length;
        for (let i = count; i < slots; i++) await place(star, star.id);
        // Depleted belts still occupy their region during the cooldown.
        if (!belts.some((b) => distance(b, star) < 120) && (await place(star, null, true)))
          belts.push(star);
      }
    },
    { timeout: 30000 },
  );
}
