import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { describe, it, expect } from "vitest";
import { colony } from "../../tests/colony";
import { getHighscores, refreshHighscores, profileScores } from "../statistics/highscores";

describe("GET /api/map/objects", () => {
  it("matches the public global points snapshot on both map paths, including tied bots", async () => {
    const me = "test-user-buildings";
    await colony("Home", me, 10);
    await colony("Leader", "Vega", 90, { MINER: 100 }); // Outside the map bounds
    await colony("Moon", "Ara", 12, { MINER: 30 });
    await colony("Twin", "Orion", 13, { MINER: 30 });
    await colony("Zero", "Nova", 14);
    await colony("Empty", "SYSTEM", 15);
    await prisma.user.update({ where: { id: "Ara" }, data: { isNpc: true } });
    const now = new Date("2026-03-19T13:00:00Z");
    await refreshHighscores(now);
    await colony("Far", "Ara", 91, { MINER: 200 }); // Live count, last published points
    await colony("New", "Lyra", 16);
    await prisma.user.update({ where: { id: "Lyra" }, data: { isSetupComplete: false } });

    const sector = async () => {
      const { body } = await request(app)
        .get("/api/map/objects?minX=10&maxX=16&minY=0&maxY=20")
        .expect(200);
      return Object.fromEntries(body.data.map((o: { id: string }) => [o.id, o]));
    };
    const objects = await sector();
    const board = await getHighscores(me, "all", "Ara", 1);
    const overall = { rank: 2, score: board.rows[0].all };
    expect(board.rows[0].rank).toBe(overall.rank);
    expect((await profileScores("Ara")).find((s) => s.category === "all")).toMatchObject(overall);
    expect(objects.Moon).toMatchObject({
      scanStatus: "unscanned",
      commander: { npc: true, planets: 2, overall },
    });
    expect(objects.Twin.commander).toMatchObject({ npc: false, planets: 1, overall });
    expect(objects.Zero.commander.overall).toEqual({ rank: null, score: 0 });
    expect(objects.New.commander).not.toHaveProperty("overall");
    expect(objects.Home.commander).not.toHaveProperty("overall");
    expect(objects.Empty).not.toHaveProperty("commander");
    const target = await request(app).get("/api/map/target?x=12&y=10&originPlanetId=Home").expect(200);
    expect(target.body.data.commander).toEqual(objects.Moon.commander);

    await refreshHighscores(now, { force: true });
    expect((await sector()).Moon.commander.overall.rank).toBe(1);
  });

  it("shows active fields and recent debris, with only regional belts at galaxy zoom", async () => {
    for (const [name, x, rarity, age] of [
      ["active", 1, 0, null],
      ["belt", 2, 5, null],
      ["legend", 5, 4, null],
      ["debris", 3, 0, 30000],
      ["expired", 4, 5, 180000],
    ] as const) {
      await prisma.spaceObject.create({
        data: {
          name, x, y: 1, type: "ASTEROID", titanium: age ? 0 : 1000, silicate: 0, isotope: 0,
          asteroid: { create: {
            composition: "Metallic", rarity, initial: 1000, reserve: 100,
            depletedAt: age ? new Date(Date.now() - age) : null,
          } },
        },
      });
    }
    const url = "/api/map/objects?minX=0&maxX=10&minY=0&maxY=10&view=";
    const system = await request(app).get(url + "system").expect(200);
    expect(system.body.data.map((o: { name: string }) => o.name).sort()).toEqual(["active", "belt", "debris", "legend"]);
    const galaxy = await request(app).get(url + "galaxy").expect(200);
    expect(galaxy.body.data.map((o: { name: string }) => o.name).sort()).toEqual(["belt"]);
  });

  it("should fetch space objects within the given bounding box", async () => {
    // 1. Setup: Create some space objects with specific coordinates
    await prisma.spaceObject.create({
      data: {
        type: "PLANET",
        name: "Test Planet 1",
        x: 10,
        y: 10,
      },
    });

    await prisma.spaceObject.create({
      data: {
        type: "ASTEROID",
        name: "Test Asteroid 1",
        x: 50,
        y: 50,
      },
    });

    await prisma.spaceObject.create({
      data: {
        type: "BLACK_HOLE",
        name: "Test Anomaly 1",
        x: 200,
        y: 200,
      },
    });

    // 2. Act: Query only the bounding box covering (0,0) to (100,100)
    const res = await request(app)
      .get(`/api/map/objects?minX=0&maxX=100&minY=0&maxY=100`)
      .set("Authorization", "Bearer mock-token");

    // 3. Assert
    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();

    const objects = res.body.data;

    // We expect the planet and asteroid only
    expect(objects.length).toBe(2);

    // Check mapping transformations
    const types = objects.map((o: any) => o.type).sort();
    expect(types).toEqual(["asteroid", "planet"]);
  });
});

describe("GET /api/map/wormholes", () => {
  it("should fetch wormholes sorted by distance to planet", async () => {
    const user = await prisma.user.create({
      data: { id: "test-wormhole-user", flux: 1000 },
    });

    const planetObj = await prisma.spaceObject.create({
      data: {
        type: "PLANET",
        name: "Home Planet",
        x: 0,
        y: 0,
        planet: {
          create: {
            ownerId: user.id,
          },
        },
      },
      include: { planet: true },
    });

    const wh1Obj = await prisma.spaceObject.create({
      data: {
        id: "wh-far",
        type: "WORMHOLE",
        name: "Far Wormhole",
        x: 100,
        y: 0,
        wormhole: {
          create: {
            threatLevel: 4,
            isClosed: false,
          },
        },
      },
    });

    const wh2Obj = await prisma.spaceObject.create({
      data: {
        id: "wh-near",
        type: "WORMHOLE",
        name: "Near Wormhole",
        x: 10,
        y: 0,
        wormhole: {
          create: {
            threatLevel: 2,
            isClosed: false,
          },
        },
      },
    });

    const res = await request(app)
      .get(`/api/map/wormholes?planetId=${planetObj.planet!.id}`)
      .set("Authorization", "Bearer mock-token");

    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();
    const wormholes = res.body.data;
    expect(wormholes).toHaveLength(2);
    expect(wormholes[0].id).toBe("wh-near");
    expect(wormholes[0].distance).toBe(10);
    expect(wormholes[1].id).toBe("wh-far");
    expect(wormholes[1].distance).toBe(100);
  });
});
