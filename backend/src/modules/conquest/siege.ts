import { botsEnabled } from "../bots/universe";
import { losePort } from "../freight/freight";
import { ResourceService } from "../resources/resourc.service";
import { spec } from "../rifts/rules";
import { Prisma } from "../../generated/prisma";
type Tx = Prisma.TransactionClient;
export async function release(tx: Tx, origin: string | null, type: string, count: number) {
  const amount = (spec(type)?.cost.population ?? 0) * count;
  if (origin && amount > 0)
    await tx.$executeRaw`UPDATE "Planet" SET population=LEAST("populationCapacity",population+${amount}) WHERE id=${origin}`;
}
export function history(c: any, message: string) {
  return [...c.history, { at: new Date().toISOString(), message }].slice(-30);
}
export async function notice(tx: Tx, recipientId: string, world: any, message: string, details = {}) {
  if (!recipientId || recipientId === "SYSTEM") return;
  await tx.message.create({
    data: {
      recipientId,
      senderId: "0",
      category: "CONQUEST",
      title: world.name + " · " + message.split(".")[0],
      tags:
        world.planet?.ownerId === recipientId && "ended" in details
          ? ["conquest", "defense"]
          : ["conquest"],
      body: JSON.stringify({
        type: "SIEGE_REPORT",
        spaceObjectId: world.id,
        targetName: world.name,
        targetX: world.x,
        targetY: world.y,
        message,
        ...details,
      }),
    },
  });
}
export async function sendHome(tx: Tx, f: any) {
  await tx.fleetMovement.updateMany({
    where: { id: f.id, status: "HOLDING" },
    data: f.ships.some((s: any) => s.count > 0)
      ? {
          status: "RETURNING",
          returnArrivalTime: new Date(Date.now() + Math.max(0, +f.arrivalTime - +f.startTime)),
        }
      : { status: "COMPLETED" },
  });
}
export async function closeSiege(tx: Tx, c: any, reason: string, victory = false) {
  const world = await tx.spaceObject.findUniqueOrThrow({
    where: { id: c.spaceObjectId },
    include: {
      planet: { include: { buildings: true } },
      incomingFleets: {
        where: { status: "HOLDING" },
        include: { ships: true, user: { select: { displayName: true } } },
      },
    },
  });
  const p = world.planet!;
  const fleets = world.incomingFleets;
  const recipients = new Set([p.ownerId, c.initiatorId, ...fleets.map((f) => f.userId)]);
  await tx.conquest.update({
    where: { id: c.id, isActive: true },
    data: {
      isActive: false,
      history: history(c, reason),
      ...(victory ? { conquestPoints: c.conquestPointsRequired } : {}),
    },
  });
  for (const f of fleets) await sendHome(tx, f);
  if (victory) {
    await ResourceService.sync(p.id, tx);
    await losePort(tx, p.id, new Date());
    await tx.planet.update({
      where: { id: p.id },
      data: {
        ownerId: c.initiatorId,
        tags: { set: [] },
        planId: null,
        autoBuild: false,
        autoShips: false,
        nextAutomation: null,
        freightRole: "off",
        freightGroup: null,
        freightStatus: null,
      },
    });
    await tx.scanReport.deleteMany({ where: { planetId: p.id } });
    for (const s of await tx.planetShip.findMany({ where: { planetId: p.id } }))
      await release(tx, p.id, s.type, s.count);
    await tx.planetShip.deleteMany({ where: { planetId: p.id } });
    for (const q of await tx.shipQueue.findMany({
      where: { planetId: p.id, status: { in: ["PENDING", "BUILDING"] } },
    }))
      await release(tx, p.id, q.shipType, q.quantity - q.completedCount);
    await tx.shipQueue.deleteMany({
      where: { planetId: p.id, status: { in: ["PENDING", "BUILDING"] } },
    });
    const outgoing = await tx.fleetMovement.findMany({
      where: { originId: p.id, status: { not: "COMPLETED" } },
      include: { ships: true },
    });
    for (const f of outgoing) {
      for (const s of f.ships) await release(tx, p.id, s.type, s.count);
      await tx.fleetShip.deleteMany({ where: { fleetMovementId: f.id } });
      await tx.fleetMovement.update({ where: { id: f.id }, data: { status: "COMPLETED" } });
      if (f.siegeId && f.status === "HOLDING" && f.missionType === "CONQUER") {
        const other = await tx.conquest.findFirst({ where: { id: f.siegeId, isActive: true } });
        if (other) await closeSiege(tx, other, "The founding fleet lost its home planet.");
      }
    }
    if (p.ownerId !== "SYSTEM" && !(await tx.planet.count({ where: { ownerId: p.ownerId } }))) {
      if (botsEnabled()) await tx.botPilot.updateMany({where:{id:p.ownerId},data:{due:null,until:null,pending:Prisma.DbNull}});
      await tx.user.update({
        where: { id: p.ownerId },
        data: { isDefeated: true, isSetupComplete: false },
      });
      await notice(tx, p.ownerId, world, "All planets lost. Set up a new command center.", {
        type: "DEFEATED",
      });
    }
  } else {
    for (const q of await tx.shipQueue.findMany({
      where: { planetId: p.id, pausedAt: { not: null } },
    })) {
      await tx.shipQueue.update({
        where: { id: q.id },
        data: {
          pausedAt: null,
          startedAt: q.startedAt ? new Date(+q.startedAt + Date.now() - Number(q.pausedAt)) : null,
        },
      });
    }
  }
  for (const id of recipients) {
    const message = victory
      ? id === p.ownerId
        ? "Planet lost. All local fleets were destroyed."
        : id === c.initiatorId
          ? reason
          : "Your side captured the planet. Survivors are returning."
      : reason;
    await notice(tx, id, world, message, {
      ended: true,
      minutes: Math.ceil((Date.now() - Number(c.startedAt)) / 60000),
      losses: c.losses,
      helpers: [
        ...new Set(
          fleets.filter((f) => f.userId !== c.initiatorId).map((f) => f.user.displayName || "Commander"),
        ),
      ],
      ...(victory && id === c.initiatorId
        ? { buildings: p.buildings.length, stock: [world.titanium, world.silicate, world.isotope] }
        : {}),
    });
  }
}
