import { rules } from "../../config/balance";
import type { CommandTx } from "../../lib/command";
import { prisma } from "../../lib/prisma";

export const protectionMs = rules.attackProtectionHours * 3600000;

// Single batched check for a sector, raid wave or individual order. Keep setup
// safe, count from first setup, and ignore forfeitures from an earlier life.
// Only the owner's own screens receive the actual expiry time.
export async function protectedOwners(tx: CommandTx, owners: string[], now = new Date()) {
  const ids = [...new Set(owners)].filter((id) => id && id !== "SYSTEM");
  const result = new Map<string, Date>();
  if (!ids.length) return result;
  const rows = await tx.$queryRaw<{ id: string; riftJoinedAt: Date }[]>`
    SELECT u.id, u."riftJoinedAt" FROM "User" u
    LEFT JOIN "Provocation" p ON p.id=u.id AND p.at>=u."riftJoinedAt" AND p.at<=${now}
    WHERE u.id=ANY(${ids}::text[]) AND (NOT u."isSetupComplete" OR
      (u."riftJoinedAt">${new Date(+now - protectionMs)} AND p.id IS NULL))`;
  for (const row of rows) result.set(row.id, new Date(+row.riftJoinedAt + protectionMs));
  return result;
}

export async function protectionUntil(id: string, tx: CommandTx = prisma, now = new Date()) {
  return (await protectedOwners(tx, [id], now)).get(id) ?? null;
}

// Both launch transactions run this before committing. A rejected launch
// cannot spend ships or forfeit the attacker's remaining shield.
export async function checkProtection(
  tx: CommandTx,
  id: string,
  target: string,
  owner: string | undefined,
  mission: string,
) {
  if (!owner || !["ATTACK", "CONQUER", "HOLD", "SCAN"].includes(mission)) return;
  const [current] = await tx.$queryRaw<
    { ownerId: string }[]
  >`SELECT "ownerId" FROM "Planet" WHERE id=${target} FOR SHARE`;
  if (current?.ownerId !== owner) throw Error("Ownership changed. Review your target.");
  if (owner === "SYSTEM") return;
  const now = new Date();
  const shields = await protectedOwners(tx, [id, owner], now);
  if (shields.has(owner))
    throw Error("Protected commander. You cannot scan, attack or besiege this planet yet.");
  if (mission !== "SCAN" && shields.has(id))
    await tx.provocation.upsert({ where: { id }, create: { id, at: now }, update: { at: now } });
}
