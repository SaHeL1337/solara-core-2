import { createHash } from "node:crypto";
import { prisma } from "../../lib/prisma";
import type { CommandTx } from "../../lib/command";

// Use the same public key in the rankings and galaxy. It survives a rename.
export const profileKey = (id: string) =>
  createHash("sha256").update(id).digest("hex").slice(0, 32);

export class NameError extends Error {}

export function validName(name: unknown): asserts name is string {
  if (typeof name !== "string" || !/^[A-Za-z0-9]{2,16}$/.test(name))
    throw new NameError("Use 2–16 letters (A–Z) or digits (0–9), without spaces.");
}

// Serialize setup and renames of the same name. The database is authoritative
// even when two users have just seen the same available suggestion.
export async function availableName(tx: CommandTx, id: string, name: string, claim = false) {
  validName(name);
  if (name.toLowerCase() === "system") return false;
  if (claim) await tx.$executeRaw`SELECT pg_advisory_xact_lock(739246, hashtext(lower(${name})))`;
  const [taken] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User" WHERE id<>${id} AND lower(replace("displayName",' ',''))=lower(${name}) LIMIT 1`;
  return !taken;
}
export async function claimName(tx: CommandTx, id: string, name: string) {
  if (!(await availableName(tx, id, name, true)))
    throw new NameError("That commander name is taken.");
}

export async function rename(id: string, name: unknown, planetId?: unknown) {
  validName(name);
  return prisma.$transaction(async (tx) => {
    if (planetId !== undefined) {
      if (typeof planetId !== "string" || !planetId)
        throw new NameError("Choose a planet you own.");
      const owned = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Planet" WHERE id=${planetId} AND "ownerId"=${id} FOR UPDATE`;
      if (!owned.length) throw new NameError("Choose a planet you own.");
      await tx.spaceObject.update({ where: { id: planetId }, data: { name } });
      // Keep fallback labels if a port later disappears. Dispatch and settlement
      // take this planet lock too. Lock shared routes in ID order for concurrent renames.
      await tx.$executeRaw`
        WITH active AS (
          SELECT id FROM "Freight"
          WHERE "dueAt" IS NOT NULL AND ("originId"=${planetId} OR "destinationId"=${planetId})
          ORDER BY id FOR UPDATE
        )
        UPDATE "Freight" f SET
          origin=CASE WHEN "originId"=${planetId} THEN ${name} ELSE origin END,
          destination=CASE WHEN "destinationId"=${planetId} THEN ${name} ELSE destination END
        FROM active WHERE f.id=active.id`;
      // Each side sees only the other port. Freeze its receipt once that side's cargo is home.
      const now = new Date();
      await tx.$executeRaw`
        WITH active AS (
          SELECT id FROM "MarketOffer" WHERE
            ("sourceId"=${planetId} AND (phase IN ('OPEN','TRANSIT') OR "targetReturn">${now})) OR
            ("targetId"=${planetId} AND (phase='TRANSIT' OR "sourceReturn">${now}))
          ORDER BY id FOR UPDATE
        )
        UPDATE "MarketOffer" f SET
          "sourceName"=CASE WHEN "sourceId"=${planetId} THEN ${name} ELSE "sourceName" END,
          "targetName"=CASE WHEN "targetId"=${planetId} THEN ${name} ELSE "targetName" END
        FROM active WHERE f.id=active.id`;
    } else {
      await claimName(tx, id, name);
      const updated = await tx.user.updateMany({
        where: { id, isSetupComplete: true, isNpc: false },
        data: { displayName: name },
      });
      if (!updated.count) throw new NameError("Finish setup first.");
    }
  });
}
