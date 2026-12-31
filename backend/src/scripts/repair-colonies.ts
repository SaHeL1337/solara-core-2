import { prisma } from "../lib/prisma";
import { assignStyles } from "../modules/bots/rules";
import { reconcilePopulation } from "../modules/resources/population";

export async function repairColonies(apply = false) {
  return prisma.$transaction(
    async (tx) => {
      if (apply) {
        // Keep the command worker and returns from changing the manifest during repair.
        await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;
        await tx.$executeRaw`LOCK TABLE "BotPilot", "Planet", "PlanetBuilding", "BuildingQueue",
        "ShipQueue", "PlanetShip", "FleetMovement", "FleetShip" IN SHARE ROW EXCLUSIVE MODE`;
      } else await tx.$executeRaw`SET TRANSACTION READ ONLY`;

      const pilots = await tx.botPilot.findMany({
        select: { id: true, style: true, routine: true },
      });
      const styles = assignStyles(pilots);
      const summary = { planets: 0, neutral: 0, owned: 0, housing: 0, styles: 0 };
      for (const pilot of pilots) {
        const style = styles.get(pilot.id);
        if (!style || style === pilot.style) continue;
        summary.styles++;
        if (apply) await tx.botPilot.update({ where: { id: pilot.id }, data: { style } });
      }
      let after = "";
      for (;;) {
        const rows = await tx.planet.findMany({
          where: { id: { gt: after } },
          select: { id: true },
          orderBy: { id: "asc" },
          take: 100,
        });
        if (!rows.length) break;
        const result = await reconcilePopulation(
          tx,
          rows.map((r) => r.id),
          apply,
        );
        summary.planets += rows.length;
        summary.neutral += result.neutral;
        summary.owned += result.owned;
        summary.housing += result.housing;
        after = rows[rows.length - 1].id;
      }
      return summary;
    },
    { isolationLevel: "RepeatableRead", timeout: 30000 },
  );
}

if (require.main === module) {
  const apply = process.argv[2] === "--apply";
  repairColonies(apply)
    .then((summary) => console.log(apply ? "Repaired" : "Preview", summary))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
