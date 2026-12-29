import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { createUser } from "../users/users.service";
import { fleetService } from "../fleet/fleet.service";
import { generateSector } from "./map.generator";
import { indexLegacySystems } from "./legacy";
import {gameConfig as game} from "../../config/balance";

describe("solar systems", () => {
  it("places reproducible sectors with clear integer orbits and uninterrupted starter supplies", () => {
    const occupied: { x: number; y: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const sector = generateSector(occupied, String(i));
      expect(generateSector([...occupied].reverse(), String(i))).toEqual(sector);
      expect(sector.home.titanium).toBe(game.newPlayerSetup.titanium);
      expect(sector.systems[0].members).toContain(sector.home);
      expect(sector.deepSpace.filter((b) => b.type === "WORMHOLE")).toHaveLength(
        game.wormholesPerPlayer,
      );
      for (const system of sector.systems) {
        const n = system.members.filter((b) => b.type === "PLANET").length;
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(9);
      }
      for (const point of [
        ...sector.deepSpace,
        ...sector.systems.flatMap((s) => [s.star, ...s.members]),
      ]) {
        expect(Number.isInteger(point.x) && Number.isInteger(point.y)).toBe(true);
        expect(
          occupied.some((p) => Math.max(Math.abs(p.x - point.x), Math.abs(p.y - point.y)) < 4),
        ).toBe(false);
        occupied.push(point);
      }
    }
  });

  it("creates one home on duplicate signup, exposes system details and rejects all missions to stars", async () => {
    const userId = "test-user-buildings";
    await Promise.all([createUser(userId), createUser(userId)]);
    const [planet] = await prisma.planet.findMany({
      where: { ownerId: userId },
      include: { spaceObject: true, buildings: true },
    });
    expect(await prisma.planet.count({ where: { ownerId: userId } })).toBe(1);
    expect(planet.buildings).toEqual([]);
    expect(planet.population).toBe(500);
    expect(planet.storageCapacity).toBe(4500);
    const worlds = await prisma.planet.findMany({include: { spaceObject: true }});
    for (const world of worlds) {
      const {titanium,silicate,isotope} = world.spaceObject;
      expect(Math.max(titanium,silicate,isotope)).toBeLessThanOrEqual(world.storageCapacity);
    }
    const star = await prisma.spaceObject.findUniqueOrThrow({
      where: { id: planet.spaceObject.systemId! },
    });
    const url = "/api/map/objects?minX=0&maxX=350&minY=100&maxY=400";
    const res = await request(app).get(url + "&view=galaxy");
    expect(res.status).toBe(200);
    expect(res.body.data.every((o: any) => ["star", "wormhole", "anomaly"].includes(o.type))).toBe(true);
    expect(res.body.data.find((o: any) => o.id === star.id).star).toMatchObject({
      owned: true,
      inhabited: 1,
      planets: 6,
      asteroids: 2,
    });
    const result = await request(app).get(url);
    expect(result.body.data.find((o: any) => o.id === planet.id).system.id).toBe(star.id);
    const target = await request(app).get(
      `/api/map/target?x=${star.x}&y=${star.y}&originPlanetId=${planet.id}`,
    );
    expect(target.body.data.type).toBe("star");
    for (const action of ["MINE", "SCAN", "EXPLORE", "ATTACK", "HOLD", "CONQUER", "SUPPORT"] as const) {
      await expect(
        fleetService.dispatchFleet(userId, planet.id, star.id, action, { FIGHTER: 1 }),
      ).rejects.toThrow("Stars cannot");
    }
    expect(await prisma.fleetMovement.count()).toBe(0);
  });

  it("indexes legacy neighbourhoods once without relocating existing targets", async () => {
    const objects = Array.from({ length: 45 }, (_, i) => ({
      id: String(i),
      x: (i % 9) * 3,
      y: Math.floor(i / 9) * 3,
      type: i % 2 ? ("ASTEROID" as const) : ("PLANET" as const),
      name: "Existing " + i,
    }));
    await prisma.spaceObject.createMany({ data: objects });
    expect(await prisma.$transaction(indexLegacySystems)).toBeGreaterThan(0);
    expect(await prisma.$transaction(indexLegacySystems)).toBe(0);
    const all = await prisma.spaceObject.findMany();
    expect(new Set(all.map((p) => p.x + "," + p.y)).size).toBe(all.length);
    for (const obj of objects) {
      const saved = all.find((p) => p.id === obj.id);
      expect(saved).toMatchObject(obj);
      if (obj.type === "PLANET") expect(saved?.systemId).toBeTruthy();
    }
  });
});
