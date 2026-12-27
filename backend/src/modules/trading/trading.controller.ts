import { Request, Response } from "express";
import * as tradingService from "./trading.service";

interface AuthenticatedRequest extends Request {
  auth: {
    userId: string;
  };
}

export const getTradingState = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.auth.userId;
    const { planetId } = req.query;

    if (!planetId || typeof planetId !== "string") {
      return res.status(400).json({ error: "planetId query parameter is required" });
    }

    const state = await tradingService.getTradingState(userId, planetId);
    res.status(200).json(state);
  } catch (error: any) {
    console.error("[Trading] getTradingState error:", error);
    res.status(400).json({ error: error.message });
  }
};

export const tradeForFlux = async (req: Request, res: Response) => {
  try {
    const { userId } = (req as AuthenticatedRequest).auth;
    const { planetId, fluxAmount, orders } = req.body;
    const data = await tradingService.exchangeFlux(userId, orders ?? [{ planetId, fluxAmount }]);
    res.status(200).json({ data });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
};
