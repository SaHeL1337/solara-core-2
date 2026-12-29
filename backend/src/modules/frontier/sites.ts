import type { FleetMovement, FleetShip, SpaceObject } from "../../generated/prisma";
import type { CommandTx } from "../../lib/command";
import { prisma } from "../../lib/prisma";
import { creditDiscovery } from "./finds";
import { eligibleOwner } from "../bots/universe";
import { lockGalaxy } from "../map/sector.service";
import { empty, materials, minute, total, take, type Ore } from "../mining/rules";
import { resolveBattle, type Unit } from "../combat/engine";
import { release } from "../conquest/siege";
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
function pirates(large: boolean) {
  return {
    name: large ? "Pirate stronghold" : "Pirate camp",
    siteKind: "PIRATE",
    fighters: large ? 3 : 1,
    sentinels: large ? 2 : 0,
    titanium: large ? 680 : 240,
    silicate: large ? 410 : 130,
    isotope: large ? 220 : 70,
  };
}
export function guards(site: { fighters: number; sentinels: number }) {
  return [
    { type: "FIGHTER", count: site.fighters },
    { type: "SENTINEL", count: site.sentinels },
  ].filter((s) => s.count);
}
export function siteDetails(o: SpaceObject) {
  if (!o.siteKind) return;
  const defenders = guards(o);
  const suggestion =
    o.siteKind === "PIRATE"
      ? Array.from({ length: 20 }, (_, i) => i + 1).find((n) => {
          const battle = resolveBattle([{ type: "FIGHTER", count: n }], defenders, 0);
          return battle.attackerWon && battle.cargo >= total(o);
        })
      : undefined;
  return {
    kind: o.siteKind,
    ends: o.siteEnds,
    fighters: o.fighters,
    sentinels: o.sentinels,
    suggestion,
    ...(o.siteKind === "PIRATE"
      ? { loot: { titanium: o.titanium, silicate: o.silicate, isotope: o.isotope } }
      : {}),
  };
}

// Shared slots stay occupied after a claim until the next rotation. No polling
// advantage and no instant replacement to farm from the same coordinates.
export async function maintainSites(now = new Date()) {
  await prisma.$transaction(
    async (tx) => {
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
        select: { id: true, star: { select: { x: true, y: true } } },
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
        .flatMap((s) =>
          ["PIRATE", "SIGNAL"].map((kind) => ({ star: s.star, kind, siteSlot: s.id + "/" + kind })),
        )
        .filter((s) => !slots.has(s.siteSlot));
      if (!missing.length) return;
      const used = await tx.spaceObject.findMany({ select: { x: true, y: true } });
      const batch = [];
      for (const { star, kind, siteSlot } of missing) {
        const point = nearby(star, used, 5, 14);
        if (!point) continue;
        used.push(point);
        batch.push({
          ...point,
          siteSlot,
          type: "SITE" as const,
          siteEnds: new Date(+now + (35 + Math.random() * 25) * minute),
          ...(kind === "PIRATE"
            ? pirates(Math.random() < 0.3)
            : { name: "Unknown signal", siteKind: kind, ...empty() }),
        });
      }
      if (batch.length) await tx.spaceObject.createMany({ data: batch });
    },
    { timeout: 15000 },
  );
}

function salvage(stock: Ore, name: string, kind: string, now: Date) {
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
export async function wreck(
  tx: CommandTx,
  center: Point,
  attackers: Unit[],
  defenders: Unit[],
  battle: ReturnType<typeof resolveBattle>,
) {
  const value = empty();
  function losses(rows: Unit[], remaining: number[]) {
    rows.forEach(({ type, count }, i) => {
      const hull = spec(type);
      if (!hull || type === "COLONY_SHIP") return;
      for (const k of materials) value[k] += (count - remaining[i]) * hull.cost[k];
    });
  }
  losses(attackers, battle.attackerSurvivors);
  losses(defenders, battle.defenderSurvivors);
  if (total(value) < 400) return;
  const stock = take(value, Math.min(30000, Math.floor(total(value) * 0.2)));
  await lockGalaxy(tx);
  const axis = (v: number) => ({ gte: v - 16, lte: v + 16 });
  const used = await tx.spaceObject.findMany({
    where: { x: axis(center.x), y: axis(center.y) },
    select: { x: true, y: true },
  });
  const point = nearby(center, used, 5, 12);
  if (point)
    await tx.spaceObject.create({
      data: { ...point, ...salvage(stock, "Shipwreck", "WRECK", new Date()) },
    });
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
}

type Flight = FleetMovement & { ships: FleetShip[] };
export async function resolveSite(tx: CommandTx, f: Flight, random = Math.random) {
  const [site] = await tx.$queryRaw<
    SpaceObject[]
  >`SELECT * FROM "SpaceObject" WHERE id=${f.targetId} FOR UPDATE`;
  const report = async (title: string, message: string, extra = {}) => {
    const planet = { name: site?.name ?? "Signal", x: f.targetX, y: f.targetY, id: f.targetId };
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
  )
    return report(
      "Site no longer active",
      "Someone got there first or the site expired. Your ships are returning.",
    );
  const where = { id: site.id },
    now = new Date();
  const spend = () =>
    tx.spaceObject.update({
      where,
      data: { siteKind: "SPENT", ...empty(), fighters: 0, sentinels: 0 },
    });
  const reward = (flux: number) => creditDiscovery(tx, f.userId, flux);
  if (site.siteKind === "SIGNAL") {
    const roll = random();
    if (roll < 0.2) {
      await spend();
      await reward(1);
      return report(
        "Ancient data · +1 Flux",
        "Your Scanner decoded an abandoned research archive. The data has been added to your account.",
        { flux: 1 },
      );
    }
    const data =
      roll < 0.4
        ? { ...pirates(false), siteEnds: new Date(+now + 45 * minute) }
        : roll < 0.6
          ? salvage(
              { titanium: 440, silicate: 290, isotope: 210 },
              "Derelict freighter",
              "WRECK",
              now,
            )
          : roll < 0.8
            ? salvage({ titanium: 180, silicate: 270, isotope: 360 }, "Lost cargo", "CACHE", now)
            : salvage({ titanium: 1150, silicate: 810, isotope: 440 }, "Rich deposit", "VEIN", now);
    await tx.spaceObject.update({ where, data });
    return report(
      "Discovered · " + data.name,
      (roll < 0.4 ? "Send warships to raid this camp." : "Send miners to collect the resources.") +
        " The coordinates are public for 45 minutes.",
      { expiresAt: data.siteEnds },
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
  await wreck(tx, site, f.ships, defenders, result);
  const loot = result.attackerWon
    ? take(
        { titanium: site.titanium, silicate: site.silicate, isotope: site.isotope },
        result.cargo,
      )
    : empty();
  const flux = result.attackerWon && random() < 0.2 ? 1 : 0;
  if (result.attackerWon || result.draw) await spend();
  else
    await tx.spaceObject.update({
      where,
      data: {
        fighters: result.defenderRemaining.FIGHTER ?? 0,
        sentinels: result.defenderRemaining.SENTINEL ?? 0,
      },
    });
  if (flux) await reward(flux);
  if (total(loot))
    await tx.fleetResource.createMany({
      data: materials
        .filter((k) => loot[k])
        .map((k) => ({ fleetMovementId: f.id, type: k.toUpperCase(), amount: loot[k] })),
    });
  const survivors = (units: Unit[], after: number[]) =>
    units.map(({ type, count }, i) => ({ type, count, left: after[i] }));
  return report(
    result.attackerWon
      ? "Pirates defeated" + (flux ? " · +1 Flux" : "")
      : result.draw
        ? "Pirate battle · draw"
        : "Pirate raid lost",
    result.attackerWon
      ? "Surviving ships loaded " + total(loot) + " materials for the journey home."
      : "No cargo recovered.",
    {
      loot,
      flux,
      attack: survivors(f.ships, result.attackerSurvivors),
      defense: survivors(defenders, result.defenderSurvivors),
    },
  );
}
