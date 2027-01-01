import type { RequestHandler } from "express";
import { prisma } from "../lib/prisma";

// Run after requireAuth. Only completed research unlocks management.
export const requirePlanning: RequestHandler = async (req, res, next) => {
  try {
    const userId = (req as typeof req & { auth: { userId: string } }).auth.userId;
    if (!(await prisma.researchedNode.count({ where: { userId, nodeId: "PLANNING" } }))) {
      res.status(403).json({ error: "Research Construction Planning first." });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
};
