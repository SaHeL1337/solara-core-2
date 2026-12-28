import { prisma } from "../lib/prisma";
import { storageCapacity } from "../modules/buildings/buildings.config.service";
import { ResourceService } from "../modules/resources/resourc.service";

// Run once after deploying the new curve. Safe to resume after any batch.
// docker compose exec -T backend node dist/scripts/upgrade-storage.js
export async function upgradeStorage() {
  let updated = 0;
  let after = "";
  for (;;) {
    const batch = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; level: number; capacity: number }[]>`
        SELECT p.id, b.level, p."storageCapacity" AS capacity
        FROM "Planet" p JOIN "SpaceObject" s ON s.id=p.id
        JOIN "PlanetBuilding" b ON b."planetId"=p.id AND b.type='STORAGE'
        WHERE p.id > ${after} ORDER BY p.id LIMIT 50 FOR UPDATE OF p,s`;
      for (const row of rows) {
        const capacity = storageCapacity(row.level);
        if (row.capacity >= capacity) continue;
        // Settle elapsed production under the previous limit before expanding.
        await ResourceService.sync(row.id, tx);
        await tx.planet.update({ where: { id: row.id }, data: { storageCapacity: capacity } });
        updated++;
      }
      return rows;
    }, { timeout: 30000 });
    if (!batch.length) return updated;
    after = batch[batch.length - 1].id;
  }
}

if (require.main === module) {
  upgradeStorage()
    .then((count) => console.log("Planets upgraded", count))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
