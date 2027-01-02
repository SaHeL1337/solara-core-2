import { readFileSync } from "node:fs";
import { expect, it, beforeEach } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { profileKey } from "../users/names";

const root = "/api/messages";
const me = "test-user-buildings";
const at = new Date(1700000000000);
const sample = {
  senderId: "0",
  recipientId: me,
  title: "Receipt",
  createdAt: at,
  body: "Delivered",
};
beforeEach(async () => {
  await prisma.user.createMany({
    data: [me, "other"].map((id) => ({
      id,
      displayName: id,
      isSetupComplete: true,
      riftJoinedAt: new Date(0),
    })),
  });
  await prisma.message.createMany({
    data: [
      ...Array.from({ length: 55 }, (_, i) => ({
        ...sample,
        id: "m" + String(i).padStart(2, "0"),
        tags: ["trade"],
      })),
      {
        ...sample,
        id: "def",
        category: "CONQUEST",
        tags: ["defense", "combat"],
        createdAt: new Date(0),
      },
      { ...sample, id: "private", recipientId: "other", tags: ["trade"] },
    ],
  });
});

it("filters the whole mailbox, counts past fifty and pages past a removed cursor with tied timestamps", async () => {
  const api = request(app);
  expect((await api.get(root + "/summary").expect(200)).body).toMatchObject({
    unread: 56,
    latest: "m54",
  });
  for (const folder of ["defense", "combat", "conquest"]) {
    const { body } = await api.get(root).query({ folder }).expect(200);
    expect(body.map((m: { id: string }) => m.id)).toEqual(["def"]);
  }
  const { body } = await api.get(root).query({ folder: "trade", limit: 5 }).expect(200);
  expect(body.map((m: { id: string }) => m.id)).toEqual(["m54", "m53", "m52", "m51", "m50"]);
  await api.delete(root + "/m50").expect(200);
  const next = await api
    .get(root)
    .query({ folder: "trade", before: body[4].createdAt, beforeId: body[4].id })
    .expect(200);
  expect(next.body).toHaveLength(50);
  expect(next.body[0].id).toBe("m49");
  await api.get(root + "?folder=constructor").expect(400);
  await api.get(root + "?limit=-1").expect(400);
  await api.get(root + "?before=bad").expect(400);
});

it("only marks the current commander's folder up to the chosen time and leaves newer mail alone", async () => {
  await prisma.message.create({ data: { ...sample, createdAt: new Date(), tags: ["trade"] } });
  const api = request(app);
  await api
    .put(root + "/read")
    .send({ through: at })
    .expect(400);
  expect(
    (
      await api
        .put(root + "/read")
        .send({ folder: "trade", through: at })
        .expect(200)
    ).body.count,
  ).toBe(55);
  expect((await api.get(root + "/summary")).body.unread).toBe(2);
  await api.put(root + "/private/read").expect(200);
  await api.delete(root + "/private").expect(200);
  expect(await prisma.message.findUnique({ where: { id: "private" } })).toMatchObject({
    isRead: false,
  });
});

it("uses public keys for senders and named historical scanners, preserving anonymous scans", async () => {
  await prisma.message.createMany({
    data: [
      {
        ...sample,
        id: "legacy",
        tags: ["scan"],
        body: JSON.stringify({ type: "SCAN_DETECTED", commander: "other" }),
      },
      { ...sample, id: "unknown", tags: ["scan"], body: JSON.stringify({ type: "SCAN_DETECTED" }) },
      { ...sample, id: "personal", senderId: "other", category: "PLAYER" },
      {
        ...sample,
        id: "siege",
        category: "CONQUEST",
        body: JSON.stringify({ type: "PLANET_UNDER_SIEGE", attackerId: "other" }),
      },
    ],
  });
  const api = request(app);
  const profile = { key: profileKey("other"), name: "other" };
  const { body } = await api.get(root + "?folder=scan").expect(200);
  expect(JSON.parse(body[0].body).commander).toBeUndefined();
  expect(JSON.parse(body[1].body).commander).toEqual(profile);
  const personal = (await api.get(root + "?folder=player")).body[0];
  expect(personal.sender).toEqual(profile);
  expect(personal.senderId).toBe(profile.key);
  const siege = (await api.get(root + "?folder=conquest")).body[0];
  expect(siege.senderId).toBe("0");
  expect(JSON.parse(siege.body)).toEqual({ type: "PLANET_UNDER_SIEGE", attacker: profile });
});

it("files historical receipts once without burying losses, player mail or unfamiliar reports", async () => {
  const full = { titanium: 30, silicate: 0, isotope: 0 };
  const blank = { ...full, titanium: 0 };
  const cargo = (collected: typeof full, addition: typeof full) =>
    JSON.stringify({ type: "MINING_DELIVERY", collected, addition });
  const mining = {
    ...sample,
    category: "MINING" as const,
    tags: ["mining"],
    createdAt: new Date(+at + 1),
  };
  await prisma.message.createMany({
    data: [
      { ...mining, id: "stored", body: cargo(full, full) },
      { ...mining, id: "overflow", body: cargo(full, { ...full, titanium: 25 }) },
      { ...mining, id: "empty", body: cargo(blank, blank) },
      { ...mining, id: "unknown", body: "{invalid" },
      { ...mining, id: "protected", body: cargo(full, full), tags: ["defense"] },
      { ...mining, id: "human", body: cargo(full, full), senderId: "other", category: "PLAYER" },
      {
        ...sample,
        id: "old",
        category: "SYSTEM",
        tags: ["progress", "ships"],
        body: '{"type":"QUEUE_COMPLETE"}',
        createdAt: new Date(+at + 2),
      },
    ],
  });
  const sql = readFileSync("prisma/mail-activity.sql", "utf8");
  const split = sql.indexOf("WITH reports");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(sql.slice(0, split));
    expect(await tx.$executeRawUnsafe(sql.slice(split))).toBe(2);
    expect(await tx.$executeRawUnsafe(sql.slice(split))).toBe(0);
  });
  const api = request(app);
  expect((await api.get(root + "/summary").expect(200)).body).toMatchObject({
    unread: 61,
    latest: "unknown",
  });
  for (const query of [
    {},
    { folder: "inbox" },
    { folder: "unread" },
    { folder: "all", isRead: false },
  ]) {
    const { body } = await api
      .get(root)
      .query({ ...query, limit: 5 })
      .expect(200);
    expect(body.map((m: { id: string }) => m.id)).toEqual([
      "unknown",
      "protected",
      "overflow",
      "human",
      "empty",
    ]);
  }
  expect((await api.get(root + "?folder=activity")).body).toMatchObject([
    { id: "old", isRead: true },
    { id: "stored", isRead: true },
  ]);
  expect((await api.get(root + "?folder=mining&isRead=true")).body).toMatchObject([
    { id: "stored" },
  ]);
  expect((await api.get(root + "?folder=all&limit=1")).body[0].id).toBe("old");
  await api
    .put(root + "/read")
    .send({ folder: "inbox", through: new Date(+at + 2) })
    .expect(200);
  expect((await api.get(root + "/summary")).body.unread).toBe(0);
  expect(await prisma.message.findUnique({ where: { id: "old" } })).toMatchObject({
    isRead: false,
    tags: ["progress", "ships", "activity"],
  });
});

it("renders historical rift notices without editing saved reports, colony names or player mail", async () => {
  const title = "Wormhole raid";
  const report = {
    type: "WORMHOLE_REPORT",
    message: "The wormhole closed. Check Wormholes at /wormholes.",
    wormholeId: "wormhole",
    origin: { name: "Caldera Wormhole", id: "wormhole" },
    target: { name: "Wormhole Base", id: "colony" },
  };
  const raw = JSON.stringify(report);
  await prisma.message.createMany({
    data: [
      { ...sample, tags: ["wormhole"], id: "old", title, body: raw },
      { ...sample, tags: ["wormhole"], id: "text", title, body: "The wormhole was sealed." },
      { ...sample, id: "player", category: "PLAYER", senderId: "other", title, body: raw },
    ],
  });
  const api = request(app);
  const { body } = await api.get(root + "?folder=wormhole").expect(200);
  expect(body[0]).toMatchObject({ title: "Rift raid", body: "The rift was sealed." });
  expect(body[1].title).toBe("Rift raid");
  expect(JSON.parse(body[1].body)).toEqual({
    ...report,
    message: "The rift closed. Check Rifts at /wormholes.",
    origin: { name: "Caldera Rift", id: "wormhole" },
  });
  expect((await api.get(root + "?folder=player").expect(200)).body[0]).toMatchObject({ title, body: raw });
  expect(await prisma.message.findUnique({ where: { id: "old" } })).toMatchObject({ title, body: raw });
});
