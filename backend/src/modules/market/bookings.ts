import type { Tx } from "../empire/holdings";
import type { Port } from "../freight/freight";

// Open listings and the two independent return legs use exactly the same
// capacity budget as ordinary freight. One indexed lookup per port batch.
export async function accountForMarket(tx: Tx, ports: Port[], now: Date) {
  if (!ports.length) return ports;
  const ids = ports.map((b) => b.p.id);
  const rows = await tx.$queryRaw<{ id: string; amount: number; back: Date | null }[]>`
    SELECT "sourceId" AS id,"giveAmount" AS amount,"sourceReturn" AS back
    FROM "MarketOffer" WHERE "sourceId"=ANY(${ids}::text[]) AND give<>'flux'
      AND (phase IN ('OPEN','TRANSIT') OR "sourceReturn">${now})
    UNION ALL
    SELECT "targetId","wantAmount","targetReturn" FROM "MarketOffer"
    WHERE "targetId"=ANY(${ids}::text[]) AND want<>'flux'
      AND (phase='TRANSIT' OR "targetReturn">${now})`;
  const byId = new Map(ports.map((b) => [b.p.id, b]));
  for (const { id, amount, back } of rows) {
    const port = byId.get(id)!;
    port.free -= amount;
    port.marketCargo += amount;
    if (back && (!port.firstReturn || back < port.firstReturn)) port.firstReturn = back;
  }
  return ports;
}
