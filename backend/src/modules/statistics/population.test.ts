import request from "supertest";
import { afterEach, expect, it, vi } from "vitest";
import app from "../../app";
import gameConfig from "../../config/game.json";
import { prisma } from "../../lib/prisma";
import { markPresent, samplePopulation } from "./population";

const now = new Date("2026-03-15T12:00:00Z");
const before = new Date(+now - 3600000);
const started = { isSetupComplete: true, riftJoinedAt: before };

afterEach(() => {
  vi.unstubAllEnvs();
});

it("counts each active commander once, ages out at 90s and preserves the online record", async () => {
  await prisma.user.createMany({
    data: [
      { id: "SYSTEM", ...started },
      { id: "new" },
      { id: "pilot", ...started },
      { id: "gone", ...started, isDefeated: true },
      { id: "reset", ...started, riftJoinedAt: new Date(+now - 500) },
    ],
  });
  for (const id of ["SYSTEM", "new", "pilot", "gone", "reset"])
    await markPresent(id, new Date(+now - 1000));
  await Promise.all([markPresent("pilot", now), markPresent("pilot", before)]);
  expect(await prisma.commanderPresence.count({ where: { userId: "pilot" } })).toBe(1);
  expect(await samplePopulation(new Date(+now + 89999))).toMatchObject({
    registered: 4,
    online: 1,
    today: 1,
    peak: 1,
  });
  expect(await samplePopulation(new Date(+now + 90000))).toMatchObject({
    online: 0,
    today: 1,
    peak: 1,
  });
  expect(await samplePopulation(new Date("2026-03-16T00:00:00Z"))).toMatchObject({
    today: 0,
    peak: 1,
  });
  await prisma.user.delete({ where: { id: "pilot" } });
  expect(await prisma.commanderPresence.findUnique({ where: { userId: "pilot" } })).toBeNull();
});

it("records bot-only peaks, respects all pause scopes and ignores failed wakeups", async () => {
  vi.stubEnv("SOLARA_BOTS", "1");
  for (const id of ["first", "second", "asleep"]) {
    await prisma.user.create({ data: { id, isNpc: true, ...started } });
    await prisma.botPilot.create({
      data: {
        id,
        style: "builder",
        routine: "daily",
        due: now,
        until: id === "asleep" ? now : new Date(+now + 60000),
      },
    });
    await prisma.botEntry.create({
      data: {
        id,
        pilot: id,
        at: before,
        kind: id === "asleep" ? "Rest" : "Visit",
        message: "test",
        details: {},
      },
    });
  }
  expect(await samplePopulation(now)).toEqual({
    registered: 3,
    online: 2,
    today: 2,
    peak: 2,
    breakdown: {
      humans: { registered: 0, online: 0, today: 0 },
      bots: { registered: 3, online: 2, today: 2 },
    },
  });
  for (const scope of ["first", "daily", "global"]) {
    await prisma.botSetting.create({ data: { scope, value: { pause: true } } });
    expect(await samplePopulation(now)).toMatchObject({
      online: scope === "first" ? 1 : 0,
      today: 2,
      peak: 2,
    });
    await prisma.botSetting.delete({ where: { scope } });
  }
  expect(await samplePopulation(new Date(+now + 60000))).toMatchObject({
    online: 0,
    today: 2,
    peak: 2,
  });
  expect(await samplePopulation(new Date("2026-03-16T00:00:00Z"))).toMatchObject({
    today: 0,
    peak: 2,
  });
});

it("uses visible active state only and keeps the breakdown behind the admin check", async () => {
  const id = "test-user-buildings";
  await prisma.user.create({ data: { id, ...started } });
  const state = (params: string) =>
    request(app)
      .get("/api/users/state?" + params)
      .expect(200);
  expect((await state("visible=1")).body.population).toBeUndefined();
  expect((await state("view=active&visible=0")).body.population.online).toBe(0);
  expect(await prisma.commanderPresence.count()).toBe(0);
  const { body } = await state("view=active&visible=1&admin=1");
  expect(body.population).toEqual({ registered: 1, online: 1, today: 1, peak: 1 });
  expect(body.presence).toBeUndefined();
  gameConfig.gameAdmins.push(id);
  try {
    const next = await state("view=active&visible=1&version=" + body.version);
    expect(next.body.planets).toBeUndefined();
    expect(next.body.population.breakdown.humans).toEqual({ registered: 1, online: 1, today: 1 });
  } finally {
    gameConfig.gameAdmins.pop();
  }
});
