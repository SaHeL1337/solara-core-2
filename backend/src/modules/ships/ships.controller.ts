import { NextFunction, Request, Response } from "express";
import { getProduction, getShips, queueShips } from "./ships.service";

interface AuthenticatedRequest extends Request {
  auth: {
    userId: string;
  };
}

export const getProductionHandler = async (req: Request, res: Response, next: NextFunction) => {
  const { planetId, watch } = req.query;
  if (typeof planetId !== "string" || !planetId) {
    return res.status(400).json({ error: "Planet ID is required" });
  }
  const { userId } = (req as AuthenticatedRequest).auth;
  const ids = typeof watch === "string" ? watch.split(",") : [];
  try {
    const data = await getProduction(userId, planetId, ids);
    res.set("Cache-Control", "no-store").json({ data });
  } catch (error) {
    next(error);
  }
};

export const getShipsHandler = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.auth.userId;
    const planetId = req.query.planetId as string;

    if (!planetId) {
      return res.status(400).json({ error: "Planet ID is required" });
    }

    const data = await getShips(userId, planetId);
    res.json({ data });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
};

export const queueShipsHandler = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const userId = authReq.auth.userId;
    const { planetId, shipType, quantity } = req.body;

    if (!planetId || !shipType || !quantity) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const result = await queueShips(userId, planetId, shipType, quantity);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
};
