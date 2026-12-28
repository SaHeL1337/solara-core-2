import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { holdings } from "../empire/holdings";
import { postOffer } from "../market/market";
import type { Good } from "../market/rules";
import { storageLimit } from "../resources/storage";

// A small rolling set of one-off orders. NPCs use the same inventory,
// capacity, interruption and settlement rules as human commanders.
const lots: [Good, number, Good, number][] = [
  ["titanium", 1000, "silicate", 900],
  ["silicate", 750, "titanium", 1250],
  ["isotope", 400, "titanium", 1100],
  ["titanium", 1500, "isotope", 650],
  ["silicate", 900, "isotope", 600],
  ["isotope", 550, "silicate", 1000],
  ["flux", 1, "titanium", 5400],
  ["flux", 1, "silicate", 3700],
  ["flux", 1, "isotope", 2200],
  ["isotope", 1700, "flux", 1],
  ["titanium", 4400, "flux", 1],
  ["silicate", 3000, "flux", 1],
];

export async function maintainNpcOffers(limit = 24) {
  const [open] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int n FROM "MarketOffer" m
    JOIN "User" u ON u.id=m."makerId" WHERE u."isNpc" AND m.phase='OPEN'`;
  if (open.n >= limit) return 0;
  // Prefer hubs close to a player, and rotate among candidates. Never give
  // NPCs replacement goods or use the system owner as a counterparty.
  const candidates = await prisma.$queryRaw<{ id: string; userId: string; flux: number }[]>`
    WITH homes AS (SELECT s.x,s.y FROM "Planet" p JOIN "SpaceObject" s ON p.id=s.id
      JOIN "User" u ON p."ownerId"=u.id WHERE NOT u."isNpc" AND u.id<>'SYSTEM'
      ORDER BY p.id LIMIT 100)
    SELECT p.id,u.id AS "userId",u.flux FROM "Planet" p
      JOIN "User" u ON u.id=p."ownerId" JOIN "SpaceObject" s ON s.id=p.id
      JOIN "PlanetBuilding" b ON b."planetId"=p.id AND b.type='TRADING_HUB' AND b.level>0
    WHERE u."isNpc" AND u.id<>'SYSTEM'
      AND NOT EXISTS(SELECT 1 FROM "MarketOffer" m WHERE m."sourceId"=p.id
        AND (m.phase IN ('OPEN','TRANSIT') OR m."createdAt">CURRENT_TIMESTAMP-interval '30 minutes'))
      AND NOT EXISTS(SELECT 1 FROM "Conquest" c WHERE c."spaceObjectId"=p.id AND c."isActive")
    ORDER BY (SELECT min((h.x::float-s.x)^2+(h.y::float-s.y)^2) FROM homes h),p.id LIMIT 80`;
  let made = 0;
  for (const c of candidates) {
    if (open.n + made >= limit) break;
    const {
      rows: [p],
    } = await holdings(c.userId, prisma, [c.id]);
    if (!p) continue;
    const options = lots.map((_, i) => lots[(i + open.n + made) % lots.length]);
    const lot = options.find(
      ([give, n, want, q]) =>
        (give === "flux" ? c.flux : p[give]) >= n &&
        (want === "flux" || storageLimit(p, want) - p[want] >= q),
    );
    if (!lot) continue;
    const [give, giveAmount, want, wantAmount] = lot;
    try {
      await postOffer(
        c.userId,
        {
          planetId: p.id,
          requestId: randomUUID(),
          give,
          giveAmount,
          want,
          wantAmount,
          maxSeconds: 3 * 3600,
        },
        true,
      );
      made++;
    } catch (error) {
      if (!(error instanceof Error) || "code" in error || error instanceof TypeError) throw error;
      // The port may have spent its cargo or changed hands since selection.
    }
  }
  return made;
}
