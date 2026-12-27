import { recallMining } from "../mining/mining.service";
import { Router } from "express";
import { fleetController } from "./fleet.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.use(requireAuth);

router.post("/dispatch", (req, res) => fleetController.dispatch(req, res));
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
