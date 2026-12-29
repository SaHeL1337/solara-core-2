import { command, type CommandTx } from "../../lib/command";
import { getTemplates } from "../templates/templates.service";
import { holdings, lockHoldings } from "./holdings";
import { assignment } from "./orders";
export function manage(
  id: string,
  ids: string[],
  b: { kind: string; tag?: string; plan?: string | null; ships?: boolean; build?: boolean },
  outer?: CommandTx,
) {
  return command(
    outer,
    async (tx) => {
      await lockHoldings(tx, id, ids);
      const where = { ownerId: id, id: { in: ids } };
      if (b.kind === "tag" || b.kind === "untag") {
        if (
          typeof b.tag !== "string" ||
          !(await tx.tag.count({ where: { userId: id, id: b.tag } }))
        )
          throw new Error("Choose a tag.");
        if (b.kind === "tag")
          await tx.$executeRaw`INSERT INTO "_PlanetTags" ("A","B") SELECT unnest(${ids}::text[]),${b.tag} ON CONFLICT DO NOTHING`;
        else
          await tx.$executeRaw`DELETE FROM "_PlanetTags" WHERE "A"=ANY(${ids}::text[]) AND "B"=${b.tag}`;
      } else if (b.kind === "assign") {
        if (b.plan !== null && !(await getTemplates(id, tx)).some((t) => t.id === b.plan))
          throw new Error("Choose a template.");
        await tx.planet.updateMany({
          where,
          data: { planId: b.plan, autoBuild: false, autoShips: false, nextAutomation: null },
        });
      } else if (b.kind === "automation") {
        const { rows, owner } = await holdings(id, tx, ids);
        const tech = new Set(owner.researchedNodes.map((n) => n.nodeId));
        const autoBuild = b.build === true,
          autoShips = b.ships === true;
        if ((autoBuild && !tech.has("AUTO_BUILD")) || (autoShips && !tech.has("AUTO_SHIPS")))
          throw new Error("Complete the required research first.");
        if ((autoBuild || autoShips) && ids.length > 1 && !tech.has("REGIONAL"))
          throw new Error("Research Regional Management for group automation.");
        const plans = await getTemplates(id, tx);
        // Pin the chosen plan. Retagging must never start a different spending policy.
        const groups = new Map<string, string[]>();
        for (const p of rows) {
          const plan = assignment(p, plans);
          if ((autoBuild || autoShips) && !plan)
            throw new Error("Assign one template to " + p.name + " first.");
          const key = autoBuild || autoShips ? plan!.id : "";
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key)!.push(p.id);
        }
        for (const [planId, group] of groups)
          await tx.planet.updateMany({
            where: { ownerId: id, id: { in: group } },
            data: {
              autoBuild,
              autoShips,
              ...(planId ? { planId } : {}),
              nextAutomation: planId ? new Date() : null,
            },
          });
      } else throw new Error("Unknown action.");
      return { count: ids.length };
    },
    { timeout: 20000 },
  );
}
