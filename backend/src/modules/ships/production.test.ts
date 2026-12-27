import request from "supertest";
import { expect, it } from "vitest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { jobService } from "../jobs/job.service";

it("returns the worker's final counts only when watching the owned order", async () => {
  const planet = await prisma.spaceObject.create({
    data: {
      type: "PLANET",
      name: "Launch site",
      planet: { create: { owner: { create: { id: "test-user-buildings" } } } },
    },
  });
  const base = {
    planetId: planet.id,
    costTitanium: 0,
    costSilicate: 0,
    costIsotope: 0,
    durationSec: 20,
    quantity: 2,
  };
  const order = await prisma.shipQueue.create({
    data: {
      ...base,
      shipType: "FIGHTER",
      position: 0,
      status: "BUILDING",
      startedAt: new Date(Date.now() - 25000),
    },
  });
  await prisma.shipQueue.create({
    data: { ...base, shipType: "MINER", position: 1, status: "PENDING" },
  });
  const read = async (watch?: string) => {
    const response = await request(app)
      .get("/api/ships/production")
      .query({ planetId: planet.id, watch })
      .expect(200);
    return response.body.data;
  };
  await jobService.processCompletedShips();
  expect(await read()).toMatchObject([
    { shipType: "FIGHTER", completedCount: 1, status: "BUILDING" },
    { shipType: "MINER", status: "PENDING" },
  ]);
  await prisma.shipQueue.update({
    where: { id: order.id },
    data: { startedAt: new Date(Date.now() - 25000) },
  });
  await jobService.processCompletedShips();
  expect(await read(order.id)).toMatchObject([
    { shipType: "FIGHTER", status: "COMPLETED", completedCount: 2 },
    { shipType: "MINER", status: "BUILDING", completedCount: 0 },
  ]);
  expect(await read()).toMatchObject([{ shipType: "MINER" }]);
  await prisma.planet.update({ where: { id: planet.id }, data: { owner: { create: { id: "other" } } } });
  expect(await read(order.id)).toEqual([]);
});
