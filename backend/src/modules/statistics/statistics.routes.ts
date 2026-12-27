import { Router } from "express";
import { statisticsController } from "./statistics.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.use(requireAuth);
router.get("/mining", (req, res) => statisticsController.getStatistics(req, res, "mining"));
router.get("/daily", (req, res) => statisticsController.getStatistics(req, res, "daily"));

export default router;
