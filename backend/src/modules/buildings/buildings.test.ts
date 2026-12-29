import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { describe, it, expect } from "vitest";
import { getBuildingConfig } from "./buildings.config.service";
import { TechtreeService } from "../techtree/techtree.service";
import { JobService } from "../jobs/job.service";
import { finishBuildings } from "../jobs/production";
import { addToQueue, getBuildings } from "./buildings.service";

describe("GET /api/health", () => {
  it("should check the health of the app", async () => {
    const res = await request(app).get(`/api/health`).set("Authorization", "Bearer mock-token");

    expect(res.status).toBe(200);
  });
});

describe("POST /api/buildings/queue", () => {
  it("charges a single order when two tabs submit the last construction slot", async () => {
    const ownerId = "test-user-buildings";
    await prisma.user.create({ data: { id: ownerId } });
    const world = await prisma.spaceObject.create({
      data: {
        type: "PLANET",
        name: "Vega",
        titanium: 1200,
        silicate: 1200,
        isotope: 1200,
        planet: { create: { ownerId, population: 500, populationCapacity: 500 } },
      },
    });
    const place = () =>
      request(app)
        .post("/api/buildings/queue")
        .send({ planetId: world.id, buildingType: "TITANIUM_MINE" });
    const results = await Promise.all([place(), place()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    const queue = await prisma.buildingQueue.findMany();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({
      planetId: world.id,
      buildingType: "TITANIUM_MINE",
      targetLevel: 1,
      status: "BUILDING",
    });
    const { cost } = getBuildingConfig("TITANIUM_MINE", 0, 1);
    const paid = await prisma.spaceObject.findUniqueOrThrow({
      where: { id: world.id },
      include: { planet: true },
    });
    expect(paid).toMatchObject({
      titanium: 1200 - cost.titanium,
      silicate: 1200 - cost.silicate,
      isotope: 1200 - cost.isotope,
      planet: { population: 500 - cost.population },
    });
  });
});

describe("GET /api/buildings/buildings", () => {
  it("should fetch available, current, and queued buildings for a user's planet", async () => {
    // 1. Setup: Create user, planet, building, and queue
    const user = await prisma.user.create({
      data: { id: "test-user-buildings", flux: 1000 },
    });

    const planetSpaceObj = await prisma.spaceObject.create({
      data: {
        type: "PLANET",
        name: "Test Planet",
        titanium: 1000,
        silicate: 1000,
        isotope: 1000,
        planet: {
          create: {
            ownerId: user.id,
          },
        },
      },
      include: {
        planet: true,
      },
    });

    const planet = planetSpaceObj.planet!;

    await prisma.planetBuilding.create({
      data: {
        planetId: planet.id,
        type: "TITANIUM_MINE",
        level: 1,
      },
    });

    await prisma.buildingQueue.create({
      data: {
        planetId: planet.id,
        buildingType: "SILICATE_MINE",
        targetLevel: 1,
        costFlux: 100,
        costTitanium: 100,
        costSilicate: 100,
        costIsotope: 100,
        durationSec: 60,
        position: 0,
        startedAt: new Date(),
        finishedAt: new Date(),
        status: "PENDING",
      },
    });

    // 2. Act: Call the API
    const res = await request(app)
      .get(`/api/buildings/buildings?planetId=${planet.id}`)
      .set("Authorization", `Bearer mock-token-for-${user.id}`);

    // 3. Assert
    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();

    const { available, current, queue } = res.body.data;

    // Check available config
    expect(available).toBeDefined();
    expect(available.TITANIUM_MINE).toBeDefined();

    // Check current buildings
    expect(current).toHaveLength(1);
    expect(current[0].type).toBe("TITANIUM_MINE");
    expect(current[0].level).toBe(1);

    // Check queued buildings
    expect(queue).toHaveLength(1);
    expect(queue[0].buildingType).toBe("SILICATE_MINE");
    expect(queue[0].status).toBe("PENDING");
  });

  it("builds one level at a time and unlocks extra waiting slots with completed research", async () => {
    const user = await prisma.user.create({
      data: { id: "test-user-queue-limit", flux: 1 },
    });

    const planetSpaceObj = await prisma.spaceObject.create({
      data: {
        type: "PLANET",
        name: "Queue Limit Planet",
        titanium: 100000,
        silicate: 100000,
        isotope: 100000,
        planet: {
          create: {
            ownerId: user.id,
            population: 500,
            populationCapacity: 500,
          },
        },
      },
      include: {
        planet: true,
      },
    });

    const planet = planetSpaceObj.planet!;

    const build = () => addToQueue(user.id, planet.id, "TITANIUM_MINE");
    const read = () => getBuildings(user.id, planet.id);
    await build();
    expect(await read()).toMatchObject({
      maxBuildQueue: 1,
      queueUnlock: { id: "QUEUE_1", name: "Construction Queue I", costFlux: 1, finishedAt: null },
    });
    await expect(build()).rejects.toThrow("Construction in progress");
    await expect(TechtreeService.startResearch(user.id, "QUEUE_2")).rejects.toThrow(
      "Requirement not met: QUEUE_1",
    );
    await expect(TechtreeService.startResearch(user.id, "QUEUE_3")).rejects.toThrow(
      "Requirement not met: QUEUE_2",
    );
    const study = await TechtreeService.startResearch(user.id, "QUEUE_1");
    expect(study).toMatchObject({ durationSec: 30, costFlux: 1 });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).flux).toBe(0);
    expect(await read()).toMatchObject({
      maxBuildQueue: 1,
      queueUnlock: { finishedAt: study.finishedAt },
    });
    await expect(build()).rejects.toThrow("Construction in progress");
    await prisma.researchQueue.update({
      where: { id: study.id },
      data: { finishedAt: new Date(0) },
    });
    await new JobService().processCompletedResearch();
    await build();
    const opening = await read();
    expect(opening).toMatchObject({ maxBuildQueue: 2, nextQueueResearch: "QUEUE_2" });
    const [first, second] = opening.queue;
    expect(first).toMatchObject({ status: "BUILDING", durationSec: 10 });
    expect(second).toMatchObject({
      status: "PENDING",
      startedAt: first.finishedAt,
      durationSec: 20,
    });
    await expect(build()).rejects.toThrow("Queue is full (max 2 buildings)");

    await finishBuildings(first.finishedAt);
    const next = await read();
    expect(next.current[0].level).toBe(1);
    expect(next.queue).toMatchObject([
      { id: second.id, status: "BUILDING", finishedAt: second.finishedAt },
    ]);
    await build();
    await prisma.researchedNode.create({ data: { userId: user.id, nodeId: "QUEUE_2" } });
    expect(await read()).toMatchObject({ maxBuildQueue: 3, nextQueueResearch: "QUEUE_3" });
    await build();
    await expect(build()).rejects.toThrow("Queue is full (max 3 buildings)");
    await prisma.researchedNode.create({ data: { userId: user.id, nodeId: "QUEUE_3" } });
    await build();
    const full = await read();
    expect(full).toMatchObject({ maxBuildQueue: 4, nextQueueResearch: null });
    expect(full.queue.map((q) => q.status)).toEqual(["BUILDING", "PENDING", "PENDING", "PENDING"]);
    await expect(build()).rejects.toThrow("Queue is full (max 4 buildings)");
    await finishBuildings(full.queue[3].finishedAt);
    expect(await read()).toMatchObject({ queue: [], current: [{ level: 5 }] });
  });
});
