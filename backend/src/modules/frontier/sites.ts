import { ResourceService } from "../resources/resourc.service";
import { storageLimit } from "../resources/storage";
import { fight } from "../chronicle/archive";
import { followUp, reinforced, spawn, surveyFind } from "./encounters";
import { regions, stageOf } from "./regions";
import type { FleetMovement, FleetShip, SpaceObject } from "../../generated/prisma";
import type { CommandTx } from "../../lib/command";
import { prisma } from "../../lib/prisma";
import { checkSurvey } from "./surveys";
import { creditDiscovery } from "./finds";
import { eligibleOwner } from "../bots/universe";
import { lockGalaxy } from "../map/sector.service";
import { empty, materials, minute, total, type Ore } from "../mining/rules";
import { resolveBattle, type Unit } from "../combat/engine";
import { release } from "../conquest/siege";
import { debris, fighterPlan, guards, outpost, profile, raidReturn, wreckMinimum } from "./pirates";
import { spec } from "../rifts/rules";

type Point = { x: number; y: number };
function nearby(center: Point, used: Point[], inner: number, outer: number) {
  for (let i = 0; i < 80; i++) {
    const a = Math.random() * 2 * Math.PI,
      r = inner + Math.random() * (outer - inner);
    const x = center.x + Math.round(Math.cos(a) * r),
      y = center.y + Math.round(Math.sin(a) * r);
    if (used.every((p) => Math.max(Math.abs(x - p.x), Math.abs(y - p.y)) >= 4)) return { x, y };
  }
}
function preview(o: ReturnType<typeof outpost>) {
  const plan = fighterPlan(o);
  return {
    name: o.name,
    fighters: o.fighters,
    sentinels: o.sentinels,
    bulwarks: o.bulwarks,
    suggestion: plan?.count,
    plan,
    fluxChance: profile(o.name).chance,
    loot: { titanium: o.titanium, silicate: o.silicate, isotope: o.isotope },
  };
}
export function siteDetails(o: SpaceObject) {
  if (!o.siteKind) return;
  const next = reinforced(o);
  return {
    kind: o.siteKind,
    ends: o.siteEnds,
    region: regions[o.regionStage].name,
    publicAt: o.publicAt && +o.publicAt > Date.now() ? o.publicAt : undefined,
    fighters: o.fighters,
    sentinels: o.sentinels,
    bulwarks: o.bulwarks,
    ...(o.siteKind === "PIRATE" ? preview({ ...o, siteKind: o.siteKind }) : {}),
    reinforcement: next ? { at: o.reinforceAt, ...preview(next) } : undefined,
  };
}

// Use the scheduled arrival, not processing time. A delayed worker must
// settle a pre-upgrade battle before changing its garrison.
async function advanceOutposts(tx: CommandTx, now: Date) {
  const due = await tx.spaceObject.findMany({
    where: { siteKind: "PIRATE", reinforceAt: { lte: now }, siteEnds: { gt: now } },
    include: {
      incomingFleets: {
        where: { status: { in: ["EN_ROUTE", "OPERATING"] } },
        select: { arrivalTime: true },
      },
    },
  });
  for (const site of due) {
    if (site.incomingFleets.some((f) => f.arrivalTime < site.reinforceAt!)) continue;
    const next = reinforced(site);
    if (next)
      await tx.spaceObject.updateMany({
        where: { id: site.id, reinforceAt: site.reinforceAt, siteKind: "PIRATE" },
        data: { ...next, reinforceAt: null },
      });
  }
}

// One local patrol per distinct owner (up to three) plus a regional target.
// Only the first patrol is guaranteed to remain a scout or camp.
export async function maintainSites(now = new Date()) {
  await prisma.$transaction(
    async (tx) => {
      await advanceOutposts(tx, now);
      await lockGalaxy(tx);
      await tx.spaceObject.deleteMany({
        where: {
          type: "SITE",
          siteEnds: { lte: now },
          incomingFleets: { none: { status: { in: ["EN_ROUTE", "OPERATING"] } } },
        },
      });
      const systems = await tx.solarSystem.findMany({
        where: {
          members: { some: { planet: { ownerId: { not: "SYSTEM" }, owner: eligibleOwner() } } },
        },
        select: {
          id: true,
          development: true,
          star: { select: { x: true, y: true } },
          members: {
            where: { planet: { ownerId: { not: "SYSTEM" }, owner: eligibleOwner() } },
            orderBy: { id: "asc" },
            select: { x: true, y: true, planet: { select: { ownerId: true } } },
          },
        },
      });
      if (!systems.length) return;
      const slots = new Set(
        (
          await tx.spaceObject.findMany({
            where: { siteSlot: { not: null } },
            select: { siteSlot: true },
          })
        ).map((o) => o.siteSlot),
      );
      const missing = systems
        .flatMap(({ id, star, members, development }) => {
          const regionStage = stageOf(development);
          const homes = [...new Map(members.map((m) => [m.planet!.ownerId, m])).values()];
          return [
            { regionStage, center: star, kind: "signal", siteSlot: id + "/SIGNAL" },
            ...homes.slice(0, 3).map((center, i) => ({
              regionStage,
              center,
              kind: "local",
              siteSlot: id + "/LOCAL/" + i,
            })),
            { regionStage, center: star, kind: "regional", siteSlot: id + "/PIRATE" },
          ];
        })
        .filter((s) => !slots.has(s.siteSlot));
      if (!missing.length) return;
      const used = await tx.spaceObject.findMany({ select: { x: true, y: true } });
      const batch = [];
      for (const { center, kind, siteSlot, regionStage } of missing) {
        const local = kind === "local";
        const point =
          nearby(center, used, local ? 7 : 5, local ? 15 : 14) ?? nearby(center, used, 14, 22);
        if (!point) continue;
        used.push(point);
        const raid =
          kind === "signal"
            ? null
            : spawn(
                regionStage,
                siteSlot.endsWith("/LOCAL/0") ? "starter" : local ? "local" : "regional",
                Math.random,
              );
        batch.push({
          ...point,
          siteSlot,
          regionStage,
          type: "SITE" as const,
          siteEnds: new Date(
            +now + (raid ? raid.seconds * 1000 : (35 + Math.random() * 25) * minute),
          ),
          reinforceAt: raid?.rise ? new Date(+now + raid.rise.seconds * 1000) : null,
          ...(raid
            ? outpost(raid.tier)
            : { name: "Unknown signal", siteKind: "SIGNAL", ...empty() }),
        });
      }
      if (batch.length) await tx.spaceObject.createMany({ data: batch });
    },
    { timeout: 15000 },
  );
}

export function exclusiveUntil(origin: Point, target: Point, raid: boolean, now: Date) {
  const flight = Math.ceil(
    Math.hypot(origin.x - target.x, origin.y - target.y) /
      spec(raid ? "FIGHTER" : "MINER").distancePerSecond,
  );
  return new Date(+now + flight * 1000 + 10 * minute);
}

export function salvage(stock: Ore, name: string, kind: string, now: Date) {
  const expiresAt = new Date(+now + 45 * minute);
  return {
    ...stock,
    name,
    type: "ASTEROID" as const,
    siteKind: kind,
    siteEnds: expiresAt,
    asteroid: {
      create: {
        composition: kind === "WRECK" ? "Salvage" : "Cache",
        initial: total(stock),
        reserve: 0,
        rarity: 1,
        expiresAt,
      },
    },
  };
}
export async function openPoint(tx: CommandTx, center: Point, inner: number, outer: number) {
  await lockGalaxy(tx);
  const axis = (v: number) => ({ gte: v - outer - 4, lte: v + outer + 4 });
  const used = await tx.spaceObject.findMany({
    where: { x: axis(center.x), y: axis(center.y) },
    select: { x: true, y: true },
  });
  return nearby(center, used, inner, outer);
}

async function placeWreck(tx: CommandTx, center: Point, stock: Ore, now: Date) {
  if (total(stock) < wreckMinimum) return;
  const point = await openPoint(tx, center, 5, 12);
  if (!point) return;
  return tx.spaceObject.create({
    data: { ...point, ...salvage(stock, "Shipwreck", "WRECK", now) },
    select: { id: true, name: true, x: true, y: true, siteEnds: true },
  });
}

export async function wreck(
  tx: CommandTx,
  center: Point,
  attackers: Unit[],
  defenders: Unit[],
  battle: ReturnType<typeof resolveBattle>,
) {
  return placeWreck(tx, center, debris(attackers, defenders, battle).stock, new Date());
}

// Leads are real shared objects. Keep the row even after a raid or depletion
// so parallel victories cannot bypass the 45-minute empire-wide limit.
async function discover(tx: CommandTx, f: Flight, now: Date, random: () => number) {
  if (!f.originId) return;
  const origin = await tx.spaceObject.findUnique({
    where: { id: f.originId },
    select: { x: true, y: true, system: { select: { development: true } } },
  });
  if (!origin) return;
  const point = await openPoint(tx, origin, 7, 14);
  if (
    !point ||
    (await tx.spaceObject.findUnique({ where: { leadOwnerId: f.userId }, select: { id: true } }))
  )
    return;
  const regionStage = stageOf(origin.system?.development ?? 0);
  const find = followUp(regionStage, random());
  const data =
    find.kind === "CACHE"
      ? salvage(find.stock, "Stolen shipment", "CACHE", now)
      : {
          type: "SITE" as const,
          ...outpost(find.tier),
          siteEnds: new Date(+now + 45 * minute),
        };
  // Give the same wing a chance to launch again after a local raid.
  const returnAllowance =
    data.type === "SITE" ? Math.min(15 * minute, Math.max(0, +f.arrivalTime - +f.startTime)) : 0;
  const site = await tx.spaceObject.create({
    data: {
      ...point,
      ...data,
      leadOwnerId: f.userId,
      regionStage,
      publicAt: new Date(+now + returnAllowance + 8 * minute),
    },
  });
  return {
    ...point,
    id: site.id,
    name: site.name,
    publicAt: site.publicAt,
    siteEnds: site.siteEnds,
    materials: total(site),
    miners: site.type === "ASTEROID",
    suggestion: siteDetails(site)?.suggestion,
  };
}

export async function validateSite(
  tx: CommandTx,
  id: string,
  o: SpaceObject,
  mission: string,
  units: Unit[],
) {
  if (o.type !== "SITE") {
    if (mission === "EXPLORE" && o.type !== "BLACK_HOLE") throw Error("Choose an unknown signal.");
    return;
  }
  if (
    o.siteKind === "PIRATE" &&
    mission === "ATTACK" &&
    units.length &&
    units.every((u) => spec(u.type)?.offense > 0)
  )
    return;
  if (o.siteKind !== "SIGNAL" || mission !== "EXPLORE")
    throw Error("Choose a live signal or send warships to a pirate outpost.");
  if (units.length !== 1 || units[0].type !== "SCANNER" || units[0].count !== 1)
    throw Error("Survey with one Scanner.");
  if (
    !(await tx.researchedNode.findUnique({
      where: { userId_nodeId: { userId: id, nodeId: "PROSPECTING" } },
    }))
  )
    throw Error("Research Prospecting first.");
  await checkSurvey(tx, id, o.id);
}

type Flight = FleetMovement & { ships: FleetShip[] };
export async function resolveSite(tx: CommandTx, f: Flight, random = Math.random) {
  const [site] = await tx.$queryRaw<
    SpaceObject[]
  >`SELECT * FROM "SpaceObject" WHERE id=${f.targetId} FOR UPDATE`;
  const report = async (title: string, message: string, extra = {}) => {
    const planet = {
      name:
        site?.publicAt && +site.publicAt > Date.now() && site.discoveredBy !== f.userId
          ? "Signal"
          : (site?.name ?? "Signal"),
      x: f.targetX,
      y: f.targetY,
      id: f.targetId,
    };
    await tx.message.create({
      data: {
        senderId: "0",
        recipientId: f.userId,
        category: f.missionType === "ATTACK" ? "ATTACK" : "EXPLORE",
        tags: ["report", "frontier"],
        title,
        body: JSON.stringify({ type: "FRONTIER", planet, message, ...extra }),
      },
    });
  };
  if (
    !site?.siteEnds ||
    +site.siteEnds <= +f.arrivalTime ||
    site.siteKind !== (f.missionType === "ATTACK" ? "PIRATE" : "SIGNAL")
  ) {
    if (f.missionType === "EXPLORE") {
      const active =
        (!site?.publicAt || site.publicAt <= new Date() || site.discoveredBy === f.userId) &&
        site?.siteEnds &&
        +site.siteEnds > Date.now() &&
        site.siteKind !== "SPENT";
      const lead =
        active && site.siteKind === "PIRATE"
          ? "Your Scanner located a pirate camp. Follow the coordinates to plan a raid."
          : active && site.type === "ASTEROID" && total(site)
            ? "Your Scanner located a shared find. Follow the coordinates to send miners."
            : "The signal is gone. Your Scanner is returning home.";
      return report("Survey missed · slot released", lead + " No survey cooldown.");
    }
    return report(
      "Site no longer active",
      "Someone got there first or the site expired. Your ships are returning.",
    );
  }
  if (site.reinforceAt && site.reinforceAt <= f.arrivalTime) {
    const next = reinforced(site);
    if (next)
      Object.assign(
        site,
        await tx.spaceObject.update({
          where: { id: site.id },
          data: { ...next, reinforceAt: null },
        }),
      );
  }
  const where = { id: site.id },
    now = new Date();
  const spend = () =>
    tx.spaceObject.update({
      where,
      data: {
        siteKind: "SPENT",
        bulwarks: 0,
        reinforceAt: null,
        ...empty(),
        fighters: 0,
        sentinels: 0,
        ...(site.siteKind === "PIRATE" && !site.leadOwnerId && !site.siteSlot?.endsWith("/SIGNAL")
          ? { siteEnds: new Date(+now + profile(site.name).respawn * minute) }
          : {}),
      },
    });
  const reward = (flux: number) => creditDiscovery(tx, f.userId, flux);
  if (site.siteKind === "SIGNAL") {
    const find = surveyFind(site.regionStage, random);
    const flux = find.flux ?? 0;
    await tx.fleetMovement.update({
      where: { id: f.id },
      data: { operateAt: f.arrivalTime, encounterFlux: flux },
    });
    if (find.kind === "flux") {
      await spend();
      await reward(flux);
      return report(
        "Ancient data · +" + flux + " Flux",
        "Your Scanner decoded an abandoned research archive. The data has been added to your account.",
        { flux },
      );
    }
    if (!f.originId) return;
    const origin = await ResourceService.sync(f.originId, tx);
    if (origin.ownerId !== f.userId) return;
    const received = empty();
    if (find.sample) {
      for (const k of materials)
        received[k] = Math.max(
          0,
          Math.min(find.sample[k], storageLimit(origin, k) - origin.spaceObject[k]),
        );
      await tx.spaceObject.update({
        where: { id: f.originId },
        data: {
          titanium: { increment: received.titanium },
          silicate: { increment: received.silicate },
          isotope: { increment: received.isotope },
        },
      });
    }
    if (flux) await reward(flux);
    if (find.sample)
      await tx.fleetMovement.update({
        where: { id: f.id },
        data: { deliveredOre: total(received) },
      });
    const publicAt = exclusiveUntil(origin.spaceObject, site, find.kind === "raid", now);
    const data =
      find.kind === "raid"
        ? { ...outpost(find.tier), siteEnds: new Date(+publicAt + 45 * minute) }
        : salvage(find.stock, find.name, find.kind, publicAt);
    await tx.spaceObject.update({
      where,
      data: { ...data, publicAt, discoveredBy: f.userId, discoveryOrigin: f.originId },
    });
    return report(
      "Discovered · " + data.name,
      (find.kind === "raid"
        ? "A pirate transmission exposed their base."
        : find.flux
          ? "The archive contained coordinates to an ancient vault."
          : "Your Scanner recovered a sample for " + origin.spaceObject.name + ".") +
        (find.sample && total(received) < total(find.sample)
          ? " Storage overflow cost " + (total(find.sample) - total(received)) + " materials."
          : ""),
      {
        flux,
        received,
        discovery: site.id,
        publicAt,
        expiresAt: data.siteEnds,
        planet: { id: site.id, name: data.name, x: site.x, y: site.y },
      },
    );
  }
  const defenders = guards(site);
  const result = resolveBattle(f.ships, defenders, 0);
  for (const [i, s] of f.ships.entries()) {
    const count = result.attackerSurvivors[i];
    if (count === s.count) continue;
    await release(tx, f.originId, s.type, s.count - count);
    await tx.fleetShip.update({ where: { id: s.id }, data: { count } });
  }
  const {
    loot,
    cargo,
    salvage: scrap,
    field,
    replacement,
    profit,
  } = raidReturn(site, f.ships, defenders, result);
  const wreckage = field ? await placeWreck(tx, site, field, now) : undefined;
  const flux = result.attackerWon && random() < profile(site.name).chance / 100 ? 1 : 0;
  const lead =
    result.attackerWon && !site.leadOwnerId && !site.discoveredBy && random() < 0.4
      ? await discover(tx, f, now, random)
      : undefined;
  if (result.attackerWon || result.draw) await spend();
  else
    await tx.spaceObject.update({
      where,
      data: {
        fighters: result.defenderRemaining.FIGHTER ?? 0,
        bulwarks: result.defenderRemaining.BULWARK ?? 0,
        reinforceAt: null,
        sentinels: result.defenderRemaining.SENTINEL ?? 0,
      },
    });
  if (result.attackerWon)
    await tx.fleetMovement.update({ where: { id: f.id }, data: { encounterFlux: flux } });
  if (flux) await reward(flux);
  if (total(cargo))
    await tx.fleetResource.createMany({
      data: materials
        .filter((k) => cargo[k])
        .map((k) => ({ fleetMovementId: f.id, type: k.toUpperCase(), amount: cargo[k] })),
    });
  await fight(tx, site, "SYSTEM", f, f.ships, defenders, result, {
    pirate: true,
    loot,
    salvage: scrap,
    debris: wreckage && field ? total(field) : 0,
  });
  const survivors = (units: Unit[], after: number[]) =>
    units.map(({ type, count }, i) => ({ type, count, left: after[i] }));
  return report(
    result.attackerWon
      ? "Pirates defeated" + (lead ? " · New lead" : "") + (flux ? " · +1 Flux" : "")
      : result.draw
        ? "Pirate battle · draw"
        : "Pirate raid lost",
    result.attackerWon
      ? "Surviving ships loaded " + total(cargo) + " materials for the journey home."
      : "No cargo recovered.",
    {
      loot,
      salvage: scrap,
      replacement,
      profit,
      wreckage,
      lead,
      flux,
      attack: survivors(f.ships, result.attackerSurvivors),
      defense: survivors(defenders, result.defenderSurvivors),
    },
  );
}
