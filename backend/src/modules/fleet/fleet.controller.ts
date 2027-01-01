import { createHash } from "node:crypto";
import { Request, Response } from "express";
import { fleetService } from "./fleet.service";

export class FleetController {
  async dispatch(req: Request, res: Response) {
    try {
      const userId = (req as any).auth?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const { originId, targetId, missionType, ships } = req.body;

      if (!originId || !targetId || !missionType || !ships) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      const movement = await fleetService.dispatchFleet(
        userId,
        originId,
        targetId,
        missionType,
        ships,
        req.body.scanMode,
        req.body.expectedSiege,
        undefined,
        req.body.expectedOutpost,
        req.body.expeditionMode,
        req.body.condition,
        req.body.expectedCommander,
        req.body.riftLossLimit,
        req.body.expectedNight,
      );

      res.status(201).json({
        message: "Fleet dispatched successfully",
        data: movement,
      });
    } catch (error: any) {
      console.error("Fleet dispatch failed:", error);
      res.status(400).json({ error: error.message });
    }
  }

  async getMovements(req: Request, res: Response) {
    try {
      const userId = (req as any).auth?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const movements = await fleetService.getMovementsForUser(userId);

      // The map and dashboard already share incoming orders through DefenseProvider.
      if (typeof req.query.version === "string") {
        const version = createHash("sha256").update(JSON.stringify(movements)).digest("hex");
        return res.json({ version, data: req.query.version === version ? undefined : movements });
      }
      res.json({ data: movements, incoming: await fleetService.incoming(userId) });
    } catch (error: any) {
      console.error("Failed to fetch fleet movements:", error);
      res.status(500).json({ error: error.message });
    }
  }
}

export const fleetController = new FleetController();
