import { beforeEach, expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { getHighscores, refreshHighscores } from "../statistics/highscores";
import { rename, profileKey } from "./names";
import { playerState } from "./users.service";

const me = "test-user-buildings",
  other = "other-private-id";
const url = "/api/users/";
beforeEach(async () => {
  await prisma.highscore.deleteMany();
  await prisma.user.createMany({
    data: [
      { id: me, isSetupComplete: true, displayName: "Orion", playerClass: "Harvester" },
      { id: other, isSetupComplete: true, displayName: "Ara", playerClass: "Bastion", isNpc: true },
    ],
  });
  for (const [id, ownerId, x] of [
    ["p1", me, 2],
    ["p2", me, 3],
    ["p3", other, 5],
  ] as const) {
    await prisma.spaceObject.create({
      data: {
        id,
        x,
        name: "Home Planet",
        type: "PLANET",
        planet: { create: { ownerId, ships: { create: { type: "MINER", count: 50 } } } },
      },
    });
  }
});

it("checks names at setup and on every rename, protects ownership and preserves setup", async () => {
  for (const name of ["X", "7".repeat(17), "Orion ", "a\nb", "A-B", "A_2", "Të", "A B", 12]) {
    await request(app)
      .post(url + "rename")
      .send({ name })
      .expect(400);
    await request(app)
      .post(url + "rename")
      .send({ name, planetId: "p1" })
      .expect(400);
  }
  await request(app)
    .post(url + "rename")
    .send({ name: "Hacked", planetId: "p3" })
    .expect(400);
  await request(app)
    .post(url + "setup")
    .send({ displayName: "New", playerClass: "Commander" })
    .expect(400);
  const before = await playerState(me, "p1", "");
  await request(app)
    .post(url + "rename")
    .send({ name: "Alpha12", planetId: "p2" })
    .expect(200);
  const after = await playerState(me, "p1", before!.version);
  expect(after?.planets?.find((p) => p.id === "p2")?.name).toBe("Alpha12");
  expect(after?.active?.name).toBe("Home Planet");
  expect(after?.playerClass).toBe("Harvester");
  await prisma.user.update({ where: { id: me }, data: { isSetupComplete: false } });
  const setup = (displayName: string) =>
    request(app)
      .post(url + "setup")
      .send({ displayName, playerClass: "Harvester" });
  await setup("First Last").expect(400);
  await setup("ARa").expect(400);
  await setup("Nova123456789012").expect(200);
});
it("resolves concurrent name claims once, including case variants", async () => {
  await prisma.user.update({ where: { id: other }, data: { isNpc: false } });
  await request(app)
    .get(url + "name?name=ara")
    .expect(200, { available: false });
  await request(app)
    .get(url + "name?name=oRion")
    .expect(200, { available: true });
  const result = await Promise.allSettled([rename(me, "North"), rename(other, "nORth")]);
  expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});
it("links a stable public profile to all owned planets and the same nine rankings without account data", async () => {
  const { body: own } = await request(app)
    .get(url + "profile")
    .expect(200);
  expect(own.mine).toBe(true);
  expect(own.planets).toHaveLength(2);
  expect(own.scores).toEqual([]);
  expect(own.planets[0]).not.toHaveProperty("titanium");
  expect(JSON.stringify(own)).not.toContain(me);
  const at = new Date("2026-03-19T13:00:00Z");
  await refreshHighscores(at);
  await refreshHighscores(new Date(+at + 86400000));
  await request(app)
    .post(url + "rename")
    .send({ name: "R1" })
    .expect(200);
  expect(
    (
      await request(app)
        .get(url + "profile/" + own.key)
        .expect(200)
    ).body.name,
  ).toBe("R1");
  const board = await getHighscores(me, "units", "Ara", 1);
  const { body } = await request(app)
    .get(url + "profile/" + board.rows[0].key)
    .expect(200);
  expect(body).toMatchObject({ name: "Ara", npc: true, mine: false, key: profileKey(other) });
  expect(JSON.stringify(body)).not.toContain(other);
  expect(body.planets).toHaveLength(1);
  expect(body.scores).toHaveLength(9);
  expect(body.scores.find((r: any) => r.category === "units")).toMatchObject({
    rank: 2,
    previousRank: 2,
    score: board.rows[0].units,
  });
  expect(body.scores.find((r: any) => r.category === "raids").rank).toBeNull();
  await request(app)
    .get(url + "profile/" + other)
    .expect(404);
});
