import { miningOverview } from "../mining/mining.service";
import { withdraw } from "../rifts/events";
import { Router } from "express";
import * as mapController from "./map.controller";
import { requireAuth } from "../../middleware/auth";

const router = Router();

router.use(requireAuth);

// Used for fetching map chunks
router.get("/objects", mapController.getObjectsInBounds);

// Used for fleet targeting
router.get("/target", mapController.getTargetInfo);

// Used for fetching resources for a specific object
router.get("/objects/:id/resources", mapController.getSpaceObjectResources);

// Used for fetching scan reports for a specific object
router.get("/objects/:id/report", mapController.getSpaceObjectReport);

// Used for fetching wormhole list and overview
router.get("/wormholes", mapController.getWormholes);

router.post("/wormholes/:id/withdraw", async (req, res) => {
  try {
    if (await withdraw(req.params.id, (req as any).auth.userId)) res.sendStatus(204);
    else res.status(409).json({ error: "No active fleets at this wormhole." });
  } catch {
    res.status(500).json({ error: "Unable to recall fleets." });
  }
});
router.get("/objects/:id/mining", async (req, res) => {
  try {
    const data = await miningOverview(req.params.id, (req as any).auth.userId);
    if (!data) return res.status(404).json({ error: "Field no longer present." });
    return res.json({ data });
  } catch {
    return res.status(500).json({ error: "Could not load mining activity." });
  }
});

export default router;
