import { scanRaid } from "../scans/raid";
import { discoveries, preview } from "../frontier/voyages";
import { surveyStatus } from "../frontier/surveys";
import { prisma } from "../../lib/prisma";
import { simulate, validPlan } from "../combat/simulation";
import { defenseAlerts } from "./alerts";
import { recallMining } from "../mining/mining.service";
import { Router } from "express";
import { fleetController } from "./fleet.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.use(requireAuth);
router.post("/simulate", (req, res) => {
  if (!validPlan(req.body))
    return res.status(400).json({ error: "Check fleet sizes, stock and building levels." });
  return res.json({ data: simulate(req.body) });
});

router.get("/scan-raid", async (req, res, next) => {
  try {
    const { originId, targetId, messageId } = req.query;
    if (typeof originId !== "string" || typeof targetId !== "string" ||
        (messageId !== undefined && typeof messageId !== "string")) return res.sendStatus(400);
    const plan = await scanRaid((req as any).auth.userId, originId, targetId, messageId);
    res.set("Cache-Control", "no-store").json(plan);
  } catch (error) {
    next(error);
  }
});

router.post("/dispatch", (req, res) => fleetController.dispatch(req, res));
router.get("/expedition", async (req, res, next) => {
  try {
    const { originId, targetId } = req.query;
    if (typeof originId !== "string" || typeof targetId !== "string") return res.sendStatus(400);
    res
      .set("Cache-Control", "no-store")
      .json(await preview((req as any).auth.userId, originId, targetId));
  } catch (error) {
    next(error);
  }
});
router.get("/discoveries", async (req, res, next) => {
  try {
    res
      .set("Cache-Control", "no-store")
      .json(
        await discoveries(
          (req as any).auth.userId,
          typeof req.query.id === "string" ? req.query.id : undefined,
        ),
      );
  } catch (error) {
    next(error);
  }
});
router.get("/surveys", async (req, res, next) => {
  try {
    const status = await surveyStatus(prisma, (req as any).auth.userId);
    res.set("Cache-Control", "no-store").json(status);
  } catch (error) {
    next(error);
  }
});
router.get("/alerts", async (req, res) => {
  try {
    res.json(await defenseAlerts((req as any).auth.userId));
  } catch {
    res.status(500).json({ error: "Could not load defense alerts." });
  }
});
router.get("/movements", (req, res) => fleetController.getMovements(req, res));

router.post("/:id/recall", async (req, res) => {
  try {
    if (!(await recallMining((req as any).auth.userId, req.params.id)))
      return res.status(409).json({ error: "Only active mining fleets can be recalled." });
    return res.sendStatus(204);
  } catch {
    return res.status(500).json({ error: "Could not recall fleet." });
  }
});
export default router;
