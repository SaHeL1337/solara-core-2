import { it, expect } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { resolveBattle } from "../combat/engine";
import { delay, fight } from "./archive";
import { feed, hall, recap, report } from "./read";
import { markPresent } from "../statistics/population";

const world = { id: "private-planet", name: "Nox", x: 30, y: 0 };
const now = new Date("2026-03-03T02:00:00Z");
const before = (ms: number) => new Date(+now - ms);
async function setup() {
  for (const id of ["alpha", "beta", "gamma"])
    await prisma.user.create({
      data: { id: "secret-" + id, displayName: id, isSetupComplete: true },
    });
  await prisma.spaceObject.create({
    data: {
      name: "Home",
      x: 0,
      y: 0,
      type: "PLANET",
      planet: { create: { ownerId: "secret-alpha" } },
    },
  });
}
async function hit(id: string, at: Date, owner = "secret-beta", attacker = "secret-alpha") {
  const a = [{ type: "FIGHTER", count: 20 }],
    b = [{ type: "FIGHTER", count: 6 }];
  return prisma.$transaction((tx) =>
    fight(
      tx,
      world,
      owner,
      { id, userId: attacker, originId: "private-" + id, missionType: "ATTACK" },
      a,
      b,
      resolveBattle(a, b, 0),
      { at, loot: { titanium: 1000, silicate: 300, isotope: 50 }, debris: 1500 },
    ),
  );
}
it("extends unpublished campaigns, keeps targets separate, and never exposes private manifests", async () => {
  await setup();
  const first = await hit("one", before(2 * delay));
  const second = await hit("two", before(delay + 1));
  expect(first.id).toBe(second.id);
  expect(await report(first.id, before(2))).toBeNull();
  const data = await report(first.id, now);
  expect(data).toMatchObject({
    origins: 2,
    waves: 2,
    damage: first.damage * 2,
    loot: 2700,
    debris: 3000,
  });
  expect(JSON.stringify(data)).not.toMatch(/secret-|private-|arrivalTime|storage|research/);
  expect((await hit("third", now)).id).not.toBe(first.id);
  expect((await hit("other", now, "secret-gamma")).id).not.toBe(first.id);
  expect((await hit("fourth", now, "secret-beta", "secret-gamma")).id).not.toBe(first.id);
  expect((await hall("battles", "today", now)).length).toBe(1);
  expect((await hall("victories", "all", now))[0].id).toBe(first.id);
  expect((await hall("raids", "yesterday", now)).length).toBe(0);
  expect((await feed("secret-alpha", "all", true, 0, now)).rows).toHaveLength(1);
  expect((await feed("secret-beta", "all", true, 0, now)).rows).toHaveLength(0);
  expect((await feed("secret-alpha", "pirates", false, 0, now)).rows).toHaveLength(0);
});
it("bounds pirate stories and separates the public records from the inbox and other boards", async () => {
  await setup();
  const names = { attacker: { key: "test", name: "Nova" } };
  await prisma.chronicle.createMany({
    data: Array.from({ length: 16 }, (_, i) => ({
      kind: "pirate",
      name: "Pirate fortress",
      tier: 5,
      attacker: "hunter" + (i % 8),
      defender: "",
      names,
      target: "test",
      x: 5,
      y: 30,
      started: before(3 * delay),
      ended: before(3 * delay),
      publish: before(delay),
      damage: 9000 + i,
      defenseLoss: 9000 + i,
      outcome: "attack",
      ships: 10,
      loot: 5000,
    })),
  });
  expect((await feed("secret-alpha", "pirates", false, 0, now)).rows).toHaveLength(5);
  const winners = await hall("pirates", "week", now);
  expect(winners).toHaveLength(10);
  expect(winners[0].damage).toBe(9015);
  expect(await hall("battles", "all", now)).toHaveLength(0);
  expect(await hall("raids", "all", now)).toHaveLength(0);
  await markPresent("secret-alpha", before(2 * delay));
  await markPresent("secret-alpha", before(10000));
  await markPresent("secret-alpha", now);
  expect(await recap("secret-alpha", false, now)).toMatchObject({
    ships: 160,
    away: true,
    since: before(2 * delay),
  });
  await request(app).get("/api/chronicle/hall?category=bad").expect(400);
  await request(app).get("/api/chronicle?section=bad").expect(400);
  await request(app).get("/api/chronicle/missing").expect(404);
});
it("withholds unpublished and active reports across all views", async () => {
  await setup();
  const a = await hit("unpublished", new Date());
  const b = await hit("active", before(5 * delay), "secret-gamma");
  await prisma.chronicle.update({ where: { id: b.id }, data: { publish: null, kind: "siege" } });
  for (const id of [a.id, b.id])
    await request(app)
      .get("/api/chronicle/" + id)
      .expect(404);
  for (const url of ["", "/brief", "/hall"]) {
    const { body } = await request(app)
      .get("/api/chronicle" + url)
      .expect(200);
    expect(body.rows).toHaveLength(0);
  }
});

it("credits the right side and keeps an eliminated commander's history readable after inbox deletion", async () => {
  await setup();
  const { profileKey } = await import("../users/names");
  const { career, appearances } = await import("./career");
  const winner = profileKey("secret-alpha"),
    loser = profileKey("secret-beta");
  const won = await hit("last", before(2 * delay));
  await prisma.chronicle.update({
    where: { id: won.id },
    data: { kind: "siege", outcome: "captured", eliminated: true, loot: 25000 },
  });
  await prisma.user.update({
    where: { id: "secret-beta" },
    data: { isDefeated: true, isSetupComplete: false },
  });
  const pending = await hit("future", now);
  await prisma.message.deleteMany();
  const a = await career(winner, now),
    b = await career(loser, now);
  expect(a).toMatchObject({
    captures: 1,
    eliminations: 1,
    best: { raid: { id: won.id }, victory: { id: won.id } },
  });
  expect(a.honors).toHaveLength(1);
  expect(b.honors[0].ranks.map((r) => r.category)).toEqual(["battles", "sieges"]);
  expect(b).toMatchObject({ captures: 0, defenses: 0, eliminations: 0 });
  expect(JSON.stringify(a)).not.toContain(pending.id);
  expect((await appearances(loser, 0, now)).rows).toHaveLength(1);
  const result = await request(app)
    .get("/api/users/profile/" + loser)
    .expect(200);
  expect(result.body).toMatchObject({ name: "beta", defeated: true, planets: [], scores: [] });
  expect(JSON.stringify(result.body)).not.toContain("secret-");
});

it("keeps the original synchronized manifest together across a worker interruption", async () => {
  await setup();
  const a = await hit("batch.1.2", before(4 * delay));
  const b = await hit("batch.2.2", before(2 * delay));
  expect(a.id).toBe(b.id);
  expect(await report(b.id, now)).toMatchObject({
    origins: 2,
    waves: 2,
    steps: [
      { waveNumber: 1, waveCount: 2 },
      { waveNumber: 2, waveCount: 2 },
    ],
  });
});
