import { prisma } from "../../lib/prisma";
import { mines } from "../../config/balance";
import { productionOwner } from "../resources/production";
import { buildingReference, isBuilding } from "./reference";
import { Request, Response } from "express";
import * as buildingsService from "./buildings.service";

interface AuthenticatedRequest extends Request {
  auth: {
    userId: string;
  };
}

export const queueBuilding = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const { planetId, buildingType } = authReq.body;
    const userId = authReq.auth.userId;

    const queueItem = await buildingsService.addToQueue(userId, planetId, buildingType);

    return res.status(201).json({
      message: "Building added to queue",
      data: queueItem,
    });
  } catch (error: any) {
    return res.status(400).json({ error: error.message });
  }
};

export const getBuildings = async (req: Request, res: Response) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const { planetId } = authReq.query;
    const userId = authReq.auth.userId;

    if (!planetId) {
      return res.status(400).json({ error: "Planet ID is required" });
    }

    const buildings = await buildingsService.getBuildings(userId, planetId as string);

    return res.status(200).json({
      message: "Buildings fetched successfully",
      data: buildings,
    });
  } catch (error: any) {
    return res.status(400).json({ error: error.message });
  }
};

export async function reference(req: Request, res: Response) {
  const type = String(req.params.type);
  if (!isBuilding(type)) return res.status(404).json({ error: "Unknown building." });
  try {
    const owner = mines.some((m) => m === type)
      ? await prisma.user.findUnique({
          where: { id: (req as AuthenticatedRequest).auth.userId },
          ...productionOwner,
        })
      : undefined;
    res.set("Cache-Control", "private, no-store");
    return res.json(buildingReference(type, owner ?? undefined));
  } catch (error) {
    console.error("Building reference unavailable", error);
    return res.status(500).json({ error: "Could not load building levels." });
  }
}
