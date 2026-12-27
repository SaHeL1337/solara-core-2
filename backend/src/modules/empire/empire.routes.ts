import { Router, Request } from "express";
import { requireAuth } from "../../middleware/auth";
import { prisma } from "../../lib/prisma";
import { getTemplates } from "../templates/templates.service";
import { materials } from "../mining/rules";
import { spec } from "../rifts/rules";
import { licenses, buyLicense } from "./licenses";
import { holdings, lockHoldings } from "./holdings";
import { assignment, constructionStatus, order } from "./orders";
import { launch, flight } from "./operations";
import shipTypes from "../../config/ships.json";
import { trading } from "../../config/game.json";
import structures from "../../config/buildings.json";
import { exchangeFlux } from "../trading/trading.service";

const router = Router();
router.use(requireAuth);
function route(
  method: "get" | "post",
  path: string,
  fn: (userId: string, r: Request) => Promise<unknown>,
) {
  router[method](path, async (req, res) => {
    try {
      res.json(await fn((req as any).auth.userId, req));
    } catch (e) {
      if (!(e instanceof Error) || "code" in e || e instanceof TypeError) {
        console.error("Empire request failed", e);
        res.status(409).json({ error: "Empire changed or unavailable. Refresh and retry." });
      } else res.status(400).json({ error: e.message });
    }
  });
}
function selection(ids: unknown): string[] {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some((id) => typeof id !== "string" || !id) ||
    new Set(ids).size !== ids.length
  )
    throw new Error("Choose distinct planets.");
  return ids;
}
const count = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const names = Object.fromEntries(
  Object.entries(shipTypes).map(([k, s]) => [
    k,
    { name: s.name, speed: s.distancePerSecond, offense: s.offense },
  ]),
);
const buildings = Object.fromEntries(Object.entries(structures).map(([k, s]) => [k, s.name]));

route("get", "/", async (id, { query: q }) => {
  const target =
    typeof q.target === "string"
      ? await prisma.spaceObject.findUnique({
          where: { id: q.target, type: "PLANET" },
          select: { id: true, x: true, y: true },
        })
      : null;
  if (q.target && !target) throw new Error("Unknown target.");
  const [{ rows, owner }, plans, capacity] = await Promise.all([
    holdings(id),
    getTemplates(id),
    licenses(id),
  ]);
  const term = String(q.search || "")
    .toLowerCase()
    .trim();
  const data = rows
    .filter(
      (p) =>
        p.id !== target?.id &&
        (!q.tag || p.tagIds.includes(String(q.tag))) &&
        (!term ||
          [p.name, p.x + ", " + p.y, p.x + "," + p.y, assignment(p, plans)?.name || ""].some((s) =>
            s.toLowerCase().includes(term),
          )),
    )
    .map((p) => {
      const plan = assignment(p, plans);
      const home = count(p.home),
        away = count(p.away);
      const combat = Object.fromEntries(
        Object.entries(p.home).filter(([k, n]) => n > 0 && spec(k)?.offense > 0),
      );
      return {
        ...p,
        plan: plan?.name,
        assigned: plan?.id,
        stationed: home,
        available: Math.round((100 * home) / Math.max(1, home + away)),
        housing: Math.round(
          (100 * (p.populationCapacity - p.population)) / Math.max(1, p.populationCapacity),
        ),
        power: Object.entries(combat).reduce((sum, [k, n]) => sum + spec(k).offense * n, 0),
        travel: target ? flight(p, target, combat) : 0,
        combat,
        danger: p.siege ? 2 : p.incoming ? 1 : 0,
      };
    })
    .filter((p) => {
      if (target && !p.power) return false;
      switch (q.filter) {
        case "idle":
          return !p.construction.length;
        case "yard":
          return !p.yard && !p.siege;
        case "danger":
          return !!p.danger;
        case "full":
          return p.storage >= 100;
        case "auto":
          return p.autoBuild || p.autoShips;
        case "trade":
          return p.flux > 0;
        case "unassigned":
          return !p.plan;
        default:
          return true;
      }
    });
  const sort = String(q.sort || "name");
  function value(p: (typeof data)[number]) {
    if (sort.startsWith("b.")) return p.buildings[sort.slice(2)] || 0;
    if (sort.startsWith("s.")) return p.home[sort.slice(2)] || 0;
    if (sort.startsWith("r.")) return p.production[sort.slice(2) as keyof typeof p.production] || 0;
    if (sort === "build") return p.construction[0]?.finish || 0;
    const val = p[sort as keyof typeof p];
    return typeof val === "number" || typeof val === "string" ? val : "";
  }
  const direction = q.desc === "1" ? -1 : 1;
  const collator = new Intl.Collator("en", { numeric: true });
  data.sort((a, b) => {
    const x = value(a),
      y = value(b);
    return (
      direction *
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : collator.compare(String(x), String(y))) || a.id.localeCompare(b.id)
    );
  });
  if (target && q.selection === "origins") {
    return data.map(({ id, name, x, y, combat, power, travel }) => ({
      id,
      name,
      x,
      y,
      combat,
      power,
      travel,
    }));
  }
  if (q.selection === "1") return data.map((p) => p.id);
  const totals = { titanium: 0, silicate: 0, isotope: 0, flux: 0, danger: 0, idle: 0, stationed: 0 };
  for (const p of data) {
    for (const k of materials) totals[k] += p.production[k];
    totals.flux += p.flux;
    totals.danger += Number(!!p.danger);
    totals.idle += Number(!p.construction.length);
    totals.stationed += p.stationed;
  }
  const tech = new Set(owner.researchedNodes.map((n) => n.nodeId));
  const size = 40;
  const page = Math.max(0, Math.min(Math.floor(Number(q.page) || 0), Math.ceil(data.length / size) - 1));
  return {
    page,
    size,
    total: data.length,
    totals,
    licenses: capacity,
    tech: [...tech],
    buildings,
    ships: names,
    plans: plans.map(({ id, name }) => ({ id, name })),
    rows: data.slice(page * size, (page + 1) * size).map((p) => ({
      ...p,
      autoConstruction: constructionStatus(p, assignment(p, plans), tech),
    })),
  };
});
route("post", "/license", (id, r) => buyLicense(id, r.body.slot));
route("post", "/launch", (id, r) => launch(id, r.body));
route("post", "/orders", async (id, { body: b }) => {
  const ids = selection(b.ids);
  if (!["upgrade", "next", "fill", "rebuild"].includes(b.kind)) throw new Error("Choose an order.");
  return order(id, ids, { kind: b.kind, type: b.type }, b.preview === true, b.expected);
});
route("post", "/quote", async (id, { body: b }) => {
  const { rows } = await holdings(id, prisma, selection(b.ids));
  return {
    rate: trading.fluxBaseRatio,
    orders: rows
      .filter((p) => p.flux > 0)
      .map((p) => ({ planetId: p.id, fluxAmount: p.flux, name: p.name })),
  };
});
route("post", "/exchange", (id, r) => exchangeFlux(id, r.body.orders));
route("post", "/manage", async (id, { body: b }) => {
  const ids = selection(b.ids);
  return prisma.$transaction(
    async (tx) => {
      await lockHoldings(tx, id, ids);
      const where = { ownerId: id, id: { in: ids } };
      if (b.kind === "tag" || b.kind === "untag") {
        if (typeof b.tag !== "string" || !(await tx.tag.count({ where: { userId: id, id: b.tag } })))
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
});
export default router;
