import { expect, it } from "vitest";
import { tech } from "../../config/balance";
import { prisma } from "../../lib/prisma";
import { jobService } from "./job.service";
import { finishBuildings, finishShips } from "./production";

it("reports a completed research project once across concurrent ticks", async () => {
  for (const id of ["pilot", "bot"]) {
    await prisma.user.create({
      data: {
        id,
        isNpc: id === "bot",
        researchQueue: {
          create: {
            nodeId: "PRODUCTION_1",
            status: "BUILDING",
            costFlux: 50,
            durationSec: 60,
            startedAt: new Date(0),
            finishedAt: new Date(60000),
          },
        },
      },
    });
  }
  await Promise.all([jobService.processCompletedResearch(), jobService.processCompletedResearch()]);
  expect(await prisma.researchedNode.count()).toBe(2);
  const reports = await prisma.message.findMany();
  expect(reports).toHaveLength(1);
  expect(reports[0].recipientId).toBe("pilot");
  expect(JSON.parse(reports[0].body)).toEqual({
    type: "RESEARCH_COMPLETE",
    nodeId: "PRODUCTION_1",
    name: tech.PRODUCTION_1.name,
    benefits: tech.PRODUCTION_1.benefits,
  });
});

it("summarizes finished manual queues by owner, skipping partial, automated and NPC jobs", async () => {
  const start = Date.now();
  const at = (seconds: number) => new Date(start + seconds * 1000);
  const costs = { costTitanium: 0, costSilicate: 0, costIsotope: 0, durationSec: 10 };
  await prisma.user.createMany({ data: [{ id: "pilot" }, { id: "bot", isNpc: true }] });
  for (const id of ["a", "b", "auto", "npc"]) {
    await prisma.spaceObject.create({
      data: {
        id,
        name: id,
        x: -7,
        y: 0,
        type: "PLANET",
        planet: {
          create: {
            ownerId: id === "npc" ? "bot" : "pilot",
            autoBuild: id === "auto",
            autoShips: id === "auto",
            queue: {
              create: [0, 1].map((position) => ({
                ...costs,
                position,
                buildingType: "TITANIUM_MINE",
                targetLevel: position + 1,
                costFlux: 0,
                status: position ? "PENDING" as const : "BUILDING" as const,
                startedAt: at(position * 10),
                finishedAt: at((position + 1) * 10),
              })),
            },
            shipQueue: {
              create: [0, 1].map((position) => ({
                ...costs,
                position,
                shipType: "MINER",
                quantity: 2,
                status: position ? "PENDING" as const : "BUILDING" as const,
                startedAt: position ? null : at(0),
              })),
            },
          },
        },
      },
    });
  }
  await finishBuildings(at(10));
  await finishShips(at(10));
  expect(await prisma.message.count()).toBe(0);
  await Promise.all([finishBuildings(at(40)), finishBuildings(at(40))]);
  await Promise.all([finishShips(at(40)), finishShips(at(40))]);
  const reports = await prisma.message.findMany({ orderBy: { title: "asc" } });
  expect(reports.map((r) => r.recipientId)).toEqual(["pilot", "pilot"]);
  for (const [i, report] of reports.entries()) {
    const items = i ? [{ name: "Miner", quantity: 4 }] : [{ name: "Titanium Mine", level: 2 }];
    expect(JSON.parse(report.body)).toEqual({
      type: "QUEUE_COMPLETE",
      kind: i ? "ships" : "buildings",
      planet: { id: "a", name: "a", x: -7, y: 0 },
      items,
      more: [{ planet: { id: "b", name: "b", x: -7, y: 0 }, items }],
    });
  }
});
