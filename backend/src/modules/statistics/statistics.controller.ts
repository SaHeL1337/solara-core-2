import { Request, Response } from "express";
import { statisticsService } from "./statistics.service";

export class StatisticsController {
  async getStatistics(req: Request, res: Response, view: "daily" | "mining") {
    try {
      const userId = (req as any).auth?.userId;
      if (!userId) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      const stats =
        view === "daily"
          ? await statisticsService.getDailyStatistics(userId)
          : await statisticsService.getMiningStatistics(userId);

      res.json({ data: stats });
    } catch (error: any) {
      console.error("Failed to fetch statistics:", error);
      res.status(500).json({ error: "Could not load statistics" });
    }
  }
}

export const statisticsController = new StatisticsController();
