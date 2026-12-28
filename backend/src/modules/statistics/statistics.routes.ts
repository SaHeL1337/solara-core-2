import { getHighscores, isCategory } from "./highscores";
import { prisma } from "../../lib/prisma";
import { Router } from "express";
import { statisticsController } from "./statistics.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.use(requireAuth);
router.get("/highscores", async (req, res) => {
  const { category = "all", q = "", page = "1" } = req.query;
  if (!isCategory(category) || typeof q !== "string" || q.length > 80 ||
      typeof page !== "string" || (page !== "me" && !/^[1-9]\d{0,6}$/.test(page))) {
    return res.status(400).json({ error: "Invalid ranking options" });
  }
  try {
    const data = await getHighscores((req as any).auth.userId, category, q.trim(),
      page === "me" ? page : Number(page));
    res.set("Cache-Control", "private, no-store").json({ data });
  } catch (error) {
    console.error("Could not load highscores", error);
    res.status(500).json({ error: "Highscores unavailable" });
  }
});

router.get("/mining", (req, res) => statisticsController.getStatistics(req, res, "mining"));
router.get("/daily", (req, res) => statisticsController.getStatistics(req, res, "daily"));

router.get("/miners", async (req, res) => {
  const userId = (req as any).auth.userId;
  try {
    const rows = await prisma.$queryRaw`
 WITH daily AS (
 SELECT f."userId",f."returnArrivalTime"::date AS day, sum(r.amount)::float8 AS haul
 FROM "FleetMovement" f JOIN "FleetResource" r ON r."fleetMovementId"=f.id
 WHERE f."missionType"='MINE' AND f.status='COMPLETED' AND f."returnArrivalTime" IS NOT NULL AND r.amount>0
 AND (f."userId"=${userId} OR f."returnArrivalTime">=date_trunc('day',now() AT TIME ZONE 'UTC'))
 AND EXISTS(SELECT 1 FROM "FleetShip" s WHERE s."fleetMovementId"=f.id AND s.count>0)
 GROUP BY 1,2)
 SELECT u."displayName" AS name,d.haul,d."userId"=${userId} AS mine,
 (SELECT max(haul) FROM daily WHERE "userId"=${userId}) AS best
 FROM daily d JOIN "User" u ON u.id=d."userId" WHERE day=(now() AT TIME ZONE 'UTC')::date
 UNION ALL SELECT NULL,NULL,true,max(haul) FROM daily WHERE "userId"=${userId}
 ORDER BY haul DESC NULLS FIRST LIMIT 6`;
    res.json({ data: rows });
  } catch {
    res.status(500).json({ error: "Mining records unavailable." });
  }
});
export default router;
