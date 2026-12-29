import { Router, type Request, type Response, type RequestHandler } from "express";
import { prisma } from "../../lib/prisma";
import { fields, current, builtins, validate, base } from "../../config/balance";
import { classes, hours, strategies, visits, parse } from "./scenarios";
import { execute } from "./runner";
import { regionReport } from "./regionReport";
import { regions } from "../frontier/regions";

const router = Router();
function stored(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res) => {
    handler(req, res).catch((e) => {
      console.error("Balance library failed", e);
      res.status(500).json({ error: "Balance library unavailable." });
    });
  };
}
export const catalog = {
  fields,
  current,
  builtins,
  base,
  classes,
  hours,
  strategies,
  visits,
  regions,
};
router.get(
  "/regions",
  stored(async (_req, res) => {
    res.set("Cache-Control", "no-store").json(await regionReport());
  }),
);
router.get(
  "/",
  stored(async (_req, res) => {
    const saved = await prisma.balanceRevision.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, name: true, revision: true, createdAt: true },
    });
    res.set("Cache-Control", "no-store").json({ ...catalog, saved });
  }),
);
router.get(
  "/revisions/:id",
  stored(async (req, res) => {
    const row = await prisma.balanceRevision.findUnique({ where: { id: String(req.params.id) } });
    if (!row) return res.status(404).json({ error: "Revision unavailable." });
    try {
      res.json(validate(row.snapshot));
    } catch {
      res.status(409).json({ error: "Revision uses incompatible rules." });
    }
  }),
);
router.post(
  "/revisions",
  stored(async (req, res) => {
    let snapshot;
    try {
      snapshot = validate(req.body);
    } catch (e) {
      return res.status(400).json({ error: (e as Error).message });
    }
    const row = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73510432)`;
      const name = snapshot.name;
      const last = await tx.balanceRevision.findFirst({
        where: { name },
        orderBy: { revision: "desc" },
      });
      return tx.balanceRevision.create({
        data: { name, revision: (last?.revision ?? 0) + 1, snapshot },
        select: { id: true, name: true, revision: true, createdAt: true },
      });
    });
    res.status(201).json(row);
  }),
);
router.post("/validate", (req, res) => {
  try {
    res.json(validate(req.body));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
router.post("/run", async (req, res) => {
  let experiment;
  try {
    experiment = parse(req.body);
  } catch (e) {
    return res.status(400).json({ error: (e as Error).message });
  }
  try {
    res.json(await execute(experiment));
  } catch (e) {
    const message = (e as Error).message;
    const known = /^(Time limit|Two comparisons|Too many decisions)/.test(message);
    if (!known) console.error("Balance simulator failed", e);
    res
      .status(known ? 429 : 500)
      .json({ error: known ? message : "Could not complete the simulation." });
  }
});
export default router;
