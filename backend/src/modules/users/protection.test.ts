import { beforeEach, expect, it } from "vitest";
import request from "supertest";
import app from "../../app";
import { prisma } from "../../lib/prisma";
import { playerState } from "./users.service";
import { protectionUntil } from "./protection";
import { markPresent } from "../statistics/population";
import { overview } from "../rifts/overview";
import { fleetService } from "../fleet/fleet.service";
import { launch } from "../empire/operations";
import { jobService } from "../jobs/job.service";

const hour = 3600000;
const joined = new Date(Date.now() - hour);
const expiry = new Date(+joined + 48 * hour);
it("reports natural expiry once on the next visit, excluding players who already forfeited it", async () => {
  for (const id of ["alpha", "beta"]) await markPresent(id, new Date(+expiry - 1));
  await prisma.provocation.create({data:{id:"beta",at:new Date(+joined+hour)}});
  await Promise.all([markPresent("alpha", expiry),markPresent("alpha", new Date(+expiry+100)),markPresent("beta",expiry)]);
  const notices=await prisma.message.findMany();
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({recipientId:"alpha",createdAt:expiry});
  expect(JSON.parse(notices[0].body)).toEqual({type:"PROTECTION_ENDED",reason:"expired"});
  await prisma.message.delete({where:{id:notices[0].id}});
  await markPresent("alpha",new Date(+expiry+hour));
  expect(await prisma.message.count()).toBe(0);
});
beforeEach(async () => {
  await prisma.user.createMany({
    data: ["alpha", "beta", "SYSTEM"].map((id) => ({
      id,
      riftJoinedAt: joined,
      isSetupComplete: true,
      colonyLicenses: 3,
    })),
  });
  for (const [id, ownerId, x] of [
    ["from", "alpha", 1],
    ["wing", "alpha", 2],
    ["target", "beta", 12],
    ["neutral", "SYSTEM", 14],
  ] as const) {
    await prisma.spaceObject.create({
      data: {
        id,
        x,
        y: 1,
        type: "PLANET",
        name: id,
        titanium: 300,
        planet: {
          create: {
            ownerId,
            ships: {
              create: [
                { type: "FIGHTER", count: 20 },
                { type: "SCANNER", count: 5 },
                { type: "COLONY_SHIP", count: 1 },
              ],
            },
          },
        },
      },
    });
  }
});
const attack = () =>
  fleetService.dispatchFleet("alpha", "from", "target", "ATTACK", { FIGHTER: 1 });
const campaign = () =>
  launch("alpha", {
    mission: "ATTACK",
    targetId: "target",
    owner: "beta",
    expectedSiege: null,
    sync: false,
    waves: ["from", "wing"].map((originId) => ({ originId, ships: { FIGHTER: 2 } })),
  });
const mature = () =>
  prisma.user.update({ where: { id: "beta" }, data: { riftJoinedAt: new Date(0) } });
it("covers human launches without running the bot worker and exposes only target eligibility", async () => {
  expect((await playerState("beta", "", ""))?.graceUntil).toEqual(expiry);
  expect((await overview("beta")).protectedUntil).toEqual(expiry);
  expect(await protectionUntil("beta", prisma, new Date(+expiry - 1))).toEqual(expiry);
  expect(await protectionUntil("beta", prisma, expiry)).toBeNull();
  const target = await request(app).get("/api/map/target?x=12&y=1&originPlanetId=from").expect(200);
  expect(target.body.data.protected).toBe(true);
  expect(target.body.data).not.toHaveProperty("graceUntil");
  const map = await request(app).get("/api/map/objects?minX=11&maxX=15&minY=0&maxY=2").expect(200);
  expect(map.body.data.find((o: { id: string }) => o.id === "target").protected).toBe(true);
  expect(map.body.data.find((o: { id: string }) => o.id === "neutral").protected).toBe(false);
  await expect(attack()).rejects.toThrow("Protected");
  await expect(campaign()).rejects.toThrow("Protected");
  await expect(
    fleetService.dispatchFleet("alpha", "from", "target", "SCAN", { SCANNER: 1 }),
  ).rejects.toThrow("Protected");
  await expect(
    fleetService.dispatchFleet("alpha", "from", "target", "CONQUER", {
      FIGHTER: 15,
      COLONY_SHIP: 1,
    }),
  ).rejects.toThrow("Protected");
  expect(await prisma.fleetMovement.count()).toBe(0);
  expect(await prisma.provocation.count()).toBe(0);
  expect(await prisma.message.count({ where: { tags: { has: "protection" } } })).toBe(0);
});
it("reports a forfeiture once per playthrough, even for simultaneous hostile orders", async () => {
  await mature();
  await prisma.provocation.create({ data: { id: "alpha", at: new Date(+joined - 1) } });
  const notices = () => prisma.message.findMany({ where: { tags: { has: "protection" } } });
  await expect(
    fleetService.dispatchFleet("alpha", "from", "target", "ATTACK", { FIGHTER: 25 }),
  ).rejects.toThrow("Not enough ships");
  expect(await notices()).toEqual([]);
  await Promise.all([attack(), fleetService.dispatchFleet("alpha", "wing", "target", "ATTACK", { FIGHTER: 1 })]);
  const reports = await notices();
  expect(reports).toHaveLength(1);
  expect(reports[0].recipientId).toBe("alpha");
  expect(JSON.parse(reports[0].body)).toEqual({
    type: "PROTECTION_ENDED",
    mission: "ATTACK",
    reason: "hostile",
    planet: { id: "target", name: "target", x: 12, y: 1 },
  });
});
it("allows neutral targets and scouting unprotected commanders, then drops the entire shield on attack", async () => {
  await fleetService.dispatchFleet("alpha", "from", "neutral", "ATTACK", { FIGHTER: 1 });
  await mature();
  await fleetService.dispatchFleet("alpha", "from", "target", "SCAN", { SCANNER: 1 });
  expect(await protectionUntil("alpha")).toEqual(expiry);
  await attack();
  expect((await playerState("alpha", "", ""))?.graceUntil).toBeNull();
  expect((await overview("alpha")).protectedUntil).toBeNull();
  await fleetService.dispatchFleet("beta", "target", "wing", "ATTACK", { FIGHTER: 2 });
});
it("protects the defender from reinforcements, permits relief and forfeits on an offensive commitment", async () => {
  const siege = await prisma.conquest.create({
    data: { initiatorId: "SYSTEM", spaceObjectId: "target", conquestPointsRequired: 100 },
  });
  const hold = () =>
    fleetService.dispatchFleet(
      "alpha",
      "from",
      "target",
      "HOLD",
      { FIGHTER: 2 },
      undefined,
      siege.id,
    );
  await expect(hold()).rejects.toThrow("Protected");
  await fleetService.dispatchFleet(
    "alpha",
    "from",
    "target",
    "SUPPORT",
    { FIGHTER: 2 },
    undefined,
    siege.id,
  );
  expect(await protectionUntil("alpha")).toEqual(expiry);
  await mature();
  await hold();
  expect(await protectionUntil("alpha")).toBeNull();
});
it("cancels inbound probes and attacks on a fresh start and ignores the earlier life's forfeiture", async () => {
  await mature();
  await campaign();
  await fleetService.dispatchFleet("alpha", "from", "target", "SCAN", { SCANNER: 2 });
  await prisma.provocation.create({ data: { id: "beta", at: new Date(+joined - 1) } });
  await prisma.user.update({ where: { id: "beta" }, data: { riftJoinedAt: joined } });
  await prisma.fleetMovement.updateMany({
    data: { startTime: new Date(Date.now() - 300000), arrivalTime: new Date(Date.now() - 500) },
  });
  await jobService.processFleetMovements();
  expect(await prisma.fleetMovement.count({ where: { status: "RETURNING" } })).toBe(3);
  expect(await prisma.scanReport.count()).toBe(0);
  expect(
    (await prisma.planetShip.findFirstOrThrow({ where: { planetId: "target", type: "FIGHTER" } }))
      .count,
  ).toBe(20);
  expect(await protectionUntil("beta")).toEqual(expiry);
});
