import { reportFlags } from "../messages/activity";
import { eligibleOwner } from "../bots/universe";
import { stageOf } from "../frontier/regions";
import { rules } from "../../config/balance";
import { asteroidSlots } from "../map/map.generator";
import { prisma } from "../../lib/prisma";
import { lockGalaxy } from "../map/sector.service";
import { deposit, idleExpiry, minute } from "./rules";

type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export async function maintainFields(now = new Date()) {
  await prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      const old = await tx.asteroid.findMany({
        where: {
          respawnAt: { lte: now },
          object: { incomingFleets: { none: { status: { in: ["EN_ROUTE", "OPERATING"] } } } },
        },
        include: { object: true },
      });
      const worlds = await tx.planet.findMany({
        where: { ownerId: { not: "SYSTEM" }, owner: eligibleOwner() },
        select: { ownerId: true, spaceObject: { select: { systemId: true, x: true, y: true } } },
      });
      if (!old.length && !worlds.length) return;
      const objects = await tx.spaceObject.findMany({
        select: {
          id: true,
          x: true,
          y: true,
          type: true,
          primaryOf: { select: { development: true } },
          systemId: true,
          asteroid: { select: { rarity: true } },
        },
      });
      const used: Point[] = [...objects];
      async function place(
        center: Point & { primaryOf?: { development: number } | null },
        systemId: string | null,
        belt = false,
      ) {
        for (let i = 0; i < 100; i++) {
          const angle = Math.random() * 2 * Math.PI;
          const radius = belt ? 25 + Math.random() * 18 : 11 + Math.random() * (i < 60 ? 4 : 10);
          const x = center.x + Math.round(Math.cos(angle) * radius),
            y = center.y + Math.round(Math.sin(angle) * radius * 0.8);
          if (used.some((p) => Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) < 4)) continue;
          const regionStage = stageOf(center.primaryOf?.development ?? 0);
          const { name, titanium, silicate, isotope, ...meta } = deposit(
            Math.random,
            belt,
            rules,
            regionStage,
          );
          const field = await tx.spaceObject.create({
            data: {
              name,
              x,
              y,
              type: "ASTEROID",
              systemId,
              regionStage,
              titanium,
              silicate,
              isotope,
              asteroid: {
                create: {
                  ...meta,
                  expiresAt: belt ? new Date(+now + rules.beltMinutes * minute) : idleExpiry(now),
                },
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
                  ...reportFlags(["mining"], true),
                  title: "Massive asteroid belt discovered",
                  body: JSON.stringify({
                    type: "BELT",
                    x,
                    y,
                    id: field.id,
                    expiresAt: new Date(+now + rules.beltMinutes * minute),
                  }),
                },
              });
            }
          return true;
        }
        return false;
      }
      const owners = new Map<string, Set<string>>();
      for (const world of worlds) {
        const id = world.spaceObject.systemId;
        if (!id) continue;
        if (!owners.has(id)) owners.set(id, new Set());
        owners.get(id)!.add(world.ownerId);
      }
      const stars = new Map(objects.filter((o) => o.type === "STAR").map((o) => [o.id, o]));
      const counts = new Map<string, number>();
      const retiring = new Set(old.map((a) => a.id));
      const belts: Point[] = [];
      for (const o of objects) {
        if (!o.asteroid || retiring.has(o.id)) continue;
        // A depleted field occupies its slot until cooldown and debris recovery end.
        if (o.asteroid.rarity === 5) belts.push(o);
        else if (o.systemId) counts.set(o.systemId, (counts.get(o.systemId) ?? 0) + 1);
      }
      for (const a of old) {
        // Surplus fields retire through their normal lifecycle. Unassigned legacy
        // fields keep their former behavior until assigned to a system.
        if (
          a.object.siteKind ||
          a.rarity === 5 ||
          (a.object.systemId && stars.has(a.object.systemId)) ||
          (await place(a.object, null))
        )
          await tx.spaceObject.delete({ where: { id: a.id } });
      }
      for (const star of stars.values()) {
        const players = owners.get(star.id)?.size ?? 0;
        const slots = asteroidSlots(star, players);
        for (let i = counts.get(star.id) ?? 0; i < slots; i++) await place(star, star.id);
        if (!players) continue;
        // Depleted belts still occupy their region during the cooldown.
        if (!belts.some((b) => distance(b, star) < 120) && (await place(star, null, true)))
          belts.push(star);
      }
    },
    { timeout: 30000 },
  );
}
