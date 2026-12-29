import { command, type CommandTx } from "../../lib/command";
import { Prisma } from "../../generated/prisma";
import { prisma } from "../../lib/prisma";
import { licensePrices } from "../../config/balance";

// Interpolate the early tutorial prices, then continue growing without a final tier.
export function price(slot: number) {
  for (let i = 1; i < licensePrices.length; i++) {
    const [end, cost] = licensePrices[i];
    const [start, previous] = licensePrices[i - 1];
    if (slot <= end)
      return Math.round(previous + ((cost - previous) * (slot - start)) / (end - start));
  }
  const [last, base] = licensePrices[licensePrices.length - 1];
  return Math.round(base * (slot / last) ** 1.5);
}

// An expedition changes from EN_ROUTE to an active Conquest in one transaction.
// One snapshot avoids double counting it during arrival, withdrawal or capture.
export async function licenses(userId: string, tx: Prisma.TransactionClient = prisma) {
  const [row] = await tx.$queryRaw<{ total: number; owned: number; reserved: number }[]>`
    SELECT "colonyLicenses" AS total,
      (SELECT count(*)::int FROM "Planet" WHERE "ownerId"=u.id) AS owned,
      (SELECT count(*)::int FROM "FleetMovement" WHERE "userId"=u.id AND "missionType"='CONQUER' AND status='EN_ROUTE') +
      (SELECT count(*)::int FROM "Conquest" WHERE "initiatorId"=u.id AND "isActive") AS reserved
    FROM "User" u WHERE u.id=${userId}`;
  if (!row) throw new Error("Commander unavailable.");
  return {
    ...row,
    free: Math.max(0, row.total - row.owned - row.reserved),
    next: price(row.total + 1),
  };
}

export async function buyLicense(userId: string, expected: number, outer?: CommandTx) {
  return command(outer, async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
    const current = await licenses(userId, tx);
    if (expected !== current.total + 1)
      throw new Error("License count changed. Refresh and review the next price.");
    const result = await tx.user.updateMany({
      where: { id: userId, flux: { gte: current.next } },
      data: { flux: { decrement: current.next }, colonyLicenses: { increment: 1 } },
    });
    if (!result.count) throw new Error("Not enough Flux for this license.");
    return licenses(userId, tx);
  });
}
