import { prisma } from "../lib/prisma";
import { lockPorts } from "../modules/market/settlement";
import { isGood } from "../modules/market/rules";
import { empty, materials, type Ore } from "../modules/mining/rules";
import { ResourceService } from "../modules/resources/resourc.service";

// Run with all market writers stopped. Rebuild from remaining quantities
// rather than subtracting twice on a retry. Never touch stock or trade terms
// if the previous reservations cannot be reconciled.
export async function upgradeMarketRoom() {
  return prisma.$transaction(
    async (tx) => {
      const offers = await tx.marketOffer.findMany({
        where: { phase: { in: ["OPEN", "TRANSIT"] } },
      });
      const ports = new Map<string, { keep: Ore; release: Ore }>();
      function add(id: string, key: string, amount: number, kind: "keep" | "release") {
        if (!id || !isGood(key)) throw Error("Invalid active market offer");
        if (key === "flux") return;
        const totals = ports.get(id) ?? { keep: empty(), release: empty() };
        totals[kind][key] += amount;
        ports.set(id, totals);
      }
      for (const f of offers) {
        if (f.phase === "OPEN") {
          add(f.sourceId, f.give, f.giveAmount, "keep");
          add(f.sourceId, f.want, f.wantAmount, "release");
        } else {
          add(f.sourceId, f.want, f.wantAmount, "keep");
          add(f.targetId!, f.give, f.giveAmount, "keep");
        }
      }
      const ids = [...ports.keys()];
      if ((await lockPorts(tx, ids)).length !== ids.length) throw Error("Missing market port");
      let updated = 0;
      for (const { id, marketRoom } of await tx.planet.findMany({
        where: { id: { in: ids } },
        select: { id: true, marketRoom: true },
      })) {
        const current = marketRoom as Partial<Ore>;
        const { keep, release } = ports.get(id)!;
        if (materials.every((k) => (current[k] ?? 0) === keep[k])) continue;
        if (!materials.every((k) => (current[k] ?? 0) === keep[k] + release[k]))
          throw Error("Unexpected market reservations on " + id);
        await ResourceService.sync(id, tx);
        await tx.planet.update({ where: { id }, data: { marketRoom: keep } });
        updated++;
      }
      return updated;
    },
    { timeout: 30000 },
  );
}

if (require.main === module) {
  upgradeMarketRoom()
    .then((count) => console.log("Market reservations corrected on", count, "planets"))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
