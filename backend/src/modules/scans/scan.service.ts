import { protectionUntil } from "../users/protection";
import {release} from "../conquest/siege";
import { commander } from "../fleet/reports";
import { Prisma } from "../../generated/prisma";
import { ResourceService } from "../resources/resourc.service";
import { isMode, resolve } from "./rules";

type Tx = Prisma.TransactionClient;
const point = { id: true, name: true, x: true, y: true };
const unit = { type: true, count: true };
const sections = ["resources", "buildings", "shipsOnPlanet", "shipsAway"] as const;
type Snapshot = Partial<Record<(typeof sections)[number], Prisma.InputJsonValue>>;
type Report = Snapshot & {
  ownerId?: string;
  times?: Record<string, string>;
  probeAt?: string | null;
  resistance?: string;
  failed?: boolean;
};
type Point = { id?: string; name: string; x: number; y: number };
export async function cancelScan(tx: Tx, recipientId: string, target?: Point, origin?: Point | null) {
  await tx.message.create({
    data: {
      recipientId, senderId: "0", category: "REPORT", tags: ["scan", "report"],
      title: target ? "Scan cancelled · " + target.name : "Scan cancelled",
      body: JSON.stringify({
        type: "SCAN_CANCELLED", origin, target,
        reason: "The target is no longer available for scanning. Your probes are returning home.",
      }),
    },
  });
}
export function mergeReport(
  old: { createdAt: Date; data: unknown } | null,
  ownerId: string,
  fresh: Snapshot,
  now: Date,
) {
  const previous = old?.data as Report | null;
  const saved: Snapshot = {};
  const times: Record<string, string> = {};
  for (const key of sections) {
    const known = previous?.ownerId === ownerId ? previous[key] : undefined;
    const at = previous?.times?.[key] ?? old?.createdAt.toISOString();
    if (known != null && at && (fresh[key] == null || Date.parse(at) > +now)) {
      saved[key] = known;
      times[key] = at;
    } else if (fresh[key] != null) {
      saved[key] = fresh[key];
      times[key] = now.toISOString();
    }
  }
  return { ...saved, times, ownerId };
}

type Economy = {
  spaceObject: { titanium: number; silicate: number; isotope: number };
  buildings: { type: string; level: number }[];
};

export function economySnapshot({ spaceObject, buildings }: Economy) {
  const { titanium, silicate, isotope } = spaceObject;
  return {
    resources: { titanium, silicate, isotope },
    buildings: buildings.map(({ type, level }) => ({ type, level })),
  };
}

// Both arrival paths hold the target Planet lock until settlement commits.
// createdAt versions the whole report for raid previews. A battle retains the
// last probe's outcome and timestamp (null if there has never been a probe).
export async function recordIntel(
  tx: Tx,
  userId: string,
  planetId: string,
  ownerId: string,
  fresh: Snapshot,
  now: Date,
  probe?: ReturnType<typeof resolve> & { failed: boolean },
) {
  const key = { userId, planetId };
  const where = { userId_planetId: key };
  const old = await tx.scanReport.findUnique({ where });
  if (old && old.createdAt > now) return;
  const previous = old?.data as Report | null;
  const same = previous?.ownerId === ownerId ? previous : null;
  const outcome = probe ?? {
    ...same,
    probeAt: same && old
      ? (same.probeAt === undefined ? old.createdAt.toISOString() : same.probeAt)
      : null,
  };
  const data = { ...outcome, ...mergeReport(old, ownerId, fresh, now) };
  await tx.scanReport.upsert({
    where,
    create: { ...key, data, createdAt: now },
    update: { data, createdAt: now },
  });
}

export async function resolveScan(tx: Tx, id: string) {
  const fleet = await tx.fleetMovement.findUniqueOrThrow({
    where: { id },
    include: { ships: true, origin: { select: point }, user: { select: { displayName: true } } },
  });
  if (!(["OPERATING","EN_ROUTE"] as string[]).includes(fleet.status)) return false;
  const { targetId, userId } = fleet;
  const send = (recipientId: string, title: string, payload: object) =>
    tx.message.create({
      data: {
        recipientId,
        senderId: "0",
        category: "REPORT",
        tags: recipientId===userId ? ["scan","report"] : ["scan","report","defense"],
        title,
        body: JSON.stringify(payload),
      },
    });
  if (targetId) await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${targetId} FOR UPDATE`;
  // A conquest or another worker may have finished this mission while we waited.
  if (!(await tx.fleetMovement.count({ where: { id, status:{in:["EN_ROUTE","OPERATING"]} } }))) return false;
  const planet = targetId
    ? await tx.planet.findUnique({
        where: { id: targetId },
        include: {
          spaceObject: { select: point },
          owner: { select: { displayName: true } },
          ships: { select: unit, where: { count: { gt: 0 } } },
        },
      })
    : null;
  const probes = fleet.ships.find((s) => s.type === "SCANNER");
  if (!planet || planet.ownerId === userId || !probes?.count || await protectionUntil(planet.ownerId, tx)) {
    await cancelScan(tx, userId,
      planet?.spaceObject ?? (fleet.targetX != null && fleet.targetY != null
        ? { name: "Former target", x: fleet.targetX, y: fleet.targetY }
        : undefined),
      fleet.origin,
    );
    return true;
  }
  const mode = isMode(fleet.scanMode) ? fleet.scanMode : "STANDARD";
  const result = resolve(probes.count, mode, planet.ships.find((s) => s.type === "SCANNER")?.count ?? 0);
  const fresh: Snapshot = {};
  const now = new Date();
  if (result.level >= 1) {
    const snapshot = economySnapshot(await ResourceService.sync(planet.id, tx));
    fresh.resources = snapshot.resources;
    if (result.level >= 2) fresh.buildings = snapshot.buildings;
  }
  if (result.level >= 3) fresh.shipsOnPlanet = planet.ships;
  if (result.level >= 4) {
    const away = await tx.fleetMovement.findMany({
      where: { originId: planet.id, userId: planet.ownerId, status: { not: "COMPLETED" } },
      select: {
        missionType: true,
        status: true,
        target: { select: point },
        ships: { select: unit, where: { count: { gt: 0 } } },
        arrivalTime: true,
        startTime: true,
        returnArrivalTime: true,
        scanSeconds: true,
      },
    });
    fresh.shipsAway = away.map((f) => ({
      missionType: f.missionType,
      status: f.status,
      targetName: f.target?.name ?? "Unknown",
      target: f.target,
      ships: f.ships,
      returnAt:
        f.returnArrivalTime?.toISOString() ??
        ((f.status==="EN_ROUTE"||f.status==="OPERATING") && !["HOLD","CONQUER","MINE"].includes(f.missionType)
          ? new Date(+f.arrivalTime * 2 - +f.startTime - f.scanSeconds * 1000).toISOString()
          : null),
    }));
  }
  const target = planet.spaceObject;
  const outcome = { ...result, failed: result.level === 0 };
  await recordIntel(tx, userId, planet.id, planet.ownerId, fresh, now, outcome);
  await release(tx,fleet.originId,"SCANNER",result.losses);
  if (result.losses)
    await tx.fleetShip.update({
      where: { id: probes.id },
      data: { count: { decrement: result.losses } },
    });
  await send(userId, target.name + " · " + result.label, {
    type: "SCAN_RESULT",
    target,
    origin: fleet.origin,
    owner: commander(planet.ownerId, planet.owner.displayName),
    report: { ...outcome, ...fresh, createdAt: now },
  });
  if (result.detected && planet.ownerId !== "SYSTEM") {
    await send(planet.ownerId, "Espionage detected · " + target.name, {
      type: "SCAN_DETECTED",
      target,
      count: result.count,
      losses: result.losses,
      ...(result.identified
        ? { origin: fleet.origin, commander: commander(userId, fleet.user.displayName) }
        : {}),
    });
  }
  return true;
}
