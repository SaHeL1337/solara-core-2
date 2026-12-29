import request from "supertest";
import { expect, it } from "vitest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { browserSession } from "../../tests/identity";
import { jobService } from "../jobs/job.service";
import { TechtreeService } from "./techtree.service";

async function commander(id: string) {
  await prisma.user.create({
    data: { id, playerClass: "Harvester", isSetupComplete: true, flux: 6 },
  });
  const auth = "Bearer " + browserSession(id);
  return {
    tree: () => request(app).get("/api/techtree").set("Authorization", auth).expect(200),
    goal: (nodeId: unknown, userId = id) =>
      request(app).post("/api/techtree/goal").set("Authorization", auth).send({ nodeId, userId }),
  };
}

it("saves and clears a locked goal privately without spending Flux or starting a project", async () => {
  const pilot = await commander("pilot");
  const rival = await commander("rival");
  expect((await pilot.tree()).body.researchGoalId).toBeNull();
  await pilot.goal("FAST_FREIGHT", "rival").expect(200, { researchGoalId: "FAST_FREIGHT" });
  expect((await pilot.tree()).body.researchGoalId).toBe("FAST_FREIGHT");
  expect((await rival.tree()).body.researchGoalId).toBeNull();
  await pilot.goal("HARVESTER_PROD").expect(200, { researchGoalId: "HARVESTER_PROD" });
  await pilot.goal(null).expect(200, { researchGoalId: null });
  expect((await pilot.tree()).body.researchGoalId).toBeNull();
  expect(await prisma.researchQueue.count()).toBe(0);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: "pilot" } })).flux).toBe(6);
});

it("rejects malformed, unavailable and completed goals without replacing the previous choice", async () => {
  const pilot = await commander("pilot");
  await pilot.goal("DEEP_MINING").expect(200);
  await prisma.researchedNode.create({ data: { userId: "pilot", nodeId: "QUEUE_1" } });
  for (const id of [undefined, false, 1, {}, ["QUEUE_2"], "toString", "", "MISSING"]) {
    await pilot.goal(id).expect(400, { error: "Invalid node ID" });
  }
  await pilot.goal("BASTION_SHIELD_1").expect(400, { error: "Class requirement not met" });
  await pilot.goal("QUEUE_1").expect(400, { error: "Already researched" });
  expect((await pilot.tree()).body.researchGoalId).toBe("DEEP_MINING");
  await prisma.user.update({ where: { id: "pilot" }, data: { researchGoalId: "RETIRED" } });
  expect((await pilot.tree()).body.researchGoalId).toBeNull();
});

it("keeps a longer goal across prerequisites and clears only a completed goal", async () => {
  const pilot = await commander("pilot");
  const finish = async () => {
    await prisma.researchQueue.updateMany({ data: { finishedAt: new Date(0) } });
    await jobService.processCompletedResearch();
  };
  await TechtreeService.startResearch("pilot", "QUEUE_1");
  await pilot.goal("QUEUE_1").expect(200);
  await pilot.goal("QUEUE_2").expect(200);
  await finish();
  expect((await pilot.tree()).body).toMatchObject({
    researchGoalId: "QUEUE_2",
    researched: ["QUEUE_1"],
    queue: [],
  });
  await TechtreeService.startResearch("pilot", "QUEUE_2");
  expect((await pilot.tree()).body.researchGoalId).toBe("QUEUE_2");
  await finish();
  expect((await pilot.tree()).body.researchGoalId).toBeNull();
  expect(await prisma.user.findUniqueOrThrow({ where: { id: "pilot" } })).toMatchObject({
    researchGoalId: null,
    flux: 0,
  });
});
