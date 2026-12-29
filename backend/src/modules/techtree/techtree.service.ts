import { command, type CommandTx } from "../../lib/command";
import { prisma } from "../../lib/prisma";
import { tech as techtreeConfig } from "../../config/balance";

function validNode(nodeId: unknown): nodeId is string {
  return typeof nodeId === "string" && Object.prototype.hasOwnProperty.call(techtreeConfig, nodeId);
}

function classAllows(nodeId: string, playerClass: string | null) {
  const classes: string[] = techtreeConfig[nodeId].classes;
  return !classes.length || classes.includes(playerClass ?? "");
}

export class TechtreeService {
  static async getTechtree(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        researchedNodes: true,
        researchQueue: true,
      },
    });
    if (!user) throw new Error("User not found");

    const researched = user.researchedNodes.map((r) => r.nodeId);
    const goal = user.researchGoalId;

    return {
      nodes: techtreeConfig,
      researched,
      researchGoalId:
        validNode(goal) && classAllows(goal, user.playerClass) && !researched.includes(goal)
          ? goal
          : null,
      queue: user.researchQueue.map((q) => ({
        id: q.id,
        nodeId: q.nodeId,
        status: q.status,
        durationSec: q.durationSec,
        startedAt: q.startedAt,
        finishedAt: q.finishedAt,
      })),
      playerClass: user.playerClass || "Commander",
    };
  }

  // A goal is a bookmark. Even a locked technology can be selected, regardless
  // of Flux, prerequisites and lab availability. Only startResearch pays for work.
  static async setResearchGoal(userId: string, nodeId: unknown) {
    if (nodeId !== null && !validNode(nodeId)) throw new Error("Invalid node ID");
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { playerClass: true, researchedNodes: { select: { nodeId: true } } },
      });
      if (!user) throw new Error("User not found");
      if (nodeId !== null) {
        if (!classAllows(nodeId, user.playerClass)) throw new Error("Class requirement not met");
        if (user.researchedNodes.some((r) => r.nodeId === nodeId)) throw new Error("Already researched");
      }
      return tx.user.update({
        where: { id: userId },
        data: { researchGoalId: nodeId },
        select: { researchGoalId: true },
      });
    });
  }

  static async startResearch(userId: string, nodeId: string, outer?: CommandTx) {
    if (!validNode(nodeId)) throw new Error("Invalid node ID");
    const node = techtreeConfig[nodeId];

    return command(outer, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: { researchedNodes: true, researchQueue: true },
      });
      if (!user) throw new Error("User not found");

      if (!classAllows(nodeId, user.playerClass)) throw new Error("Class requirement not met");

      for (const req of node.requirements) {
        if (!user.researchedNodes.some((r) => r.nodeId === req)) {
          throw new Error(`Requirement not met: ${req}`);
        }
      }

      if (user.researchedNodes.some((r) => r.nodeId === nodeId)) {
        throw new Error("Already researched");
      }
      if (user.researchQueue.length > 0) {
        throw new Error("Only one research can be active at a time");
      }

      if (user.flux < node.costFlux) {
        throw new Error("Not enough flux");
      }

      await tx.user.update({
        where: { id: userId },
        data: { flux: { decrement: node.costFlux } },
      });

      const now = new Date();
      const finishedAt = new Date(now.getTime() + node.buildTimeInSeconds * 1000);

      const queueItem = await tx.researchQueue.create({
        data: {
          userId,
          nodeId,
          status: "BUILDING",
          costFlux: node.costFlux,
          durationSec: node.buildTimeInSeconds,
          startedAt: now,
          finishedAt,
        },
      });

      return queueItem;
    });
  }
}
