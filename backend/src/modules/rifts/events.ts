import { riftLabel } from "./labels";
import { closure } from "../chronicle/archive";
import { protectedOwners, protectionUntil } from "../users/protection";
import { eligibleOwner } from "../bots/universe";
import { command, type CommandTx } from "../../lib/command";
import {interruptOffers} from "../market/settlement";
import {release} from "../conquest/siege";
import { location } from "../fleet/reports";
import { randomInt } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { Prisma, RiftRaid } from "../../generated/prisma";
import { lockGalaxy } from "../map/sector.service";
import { ResourceService } from "../resources/resourc.service";
import {
  defensePower,
  distance,
  hour,
  minute,
  life,
  peace,
  spec,
  stage,
  stageLength,
  prizes,
} from "./rules";

import { clock, profile, simulate, tierForRoll, type Battle } from "./operation";

type Tx = Prisma.TransactionClient;
type Place = { id: string; name: string; x: number; y: number };
function tell(
  tx: Tx, recipientId: string, title: string, message: string, rift: Place,
  event: {
    planet?: Place;
    ended?: boolean;
    arrivesAt?: Date;
    reward?: number;
    outcome?: "RAIDED" | "REPELLED" | "CANCELLED";
    lost?: { titanium:number;silicate:number;isotope:number };
    defenderShipsBefore?: {type:string; count:number}[];
    defenderShipsAfter?: Record<string,number>;
    totalDefenderDefense?: number;
  } = {},
) {
  const { planet, outcome, ...details } = event;
  const tags = ["wormhole"];
  if (outcome === "RAIDED" || outcome === "REPELLED")
    tags.push("combat", "defense", outcome === "REPELLED" ? "victory" : "defeat");
  else if (planet) tags.push("defense");
  return tx.message.create({
    data: {
      recipientId, senderId: "0", category: "SYSTEM", tags, title,
      body: JSON.stringify({
        type: "WORMHOLE_REPORT",
        message,
        wormholeId: rift.id,
        target: location(planet ?? rift),
        origin: planet && location(rift),
        outcome,
        ...details,
      }),
    },
  });
}
const names = [
  "Erebus",
  "Nyx",
  "Vesper",
  "Caldera",
  "Umbra",
  "Lacuna",
  "Orpheus",
  "Helix",
  "Cinder",
  "Meridian",
  "Nadir",
  "Abyss",
];
export async function spawnRifts(now: Date) {
  await prisma.$transaction(
    async (tx) => {
      await lockGalaxy(tx);
      const recent = new Date(+now - peace);
      const events = await tx.wormhole.findMany({
        where: { OR: [{ isClosed: false }, { closedAt: { gt: recent } }] },
        include: { spaceObject: true },
      });
      const worlds = await tx.planet.findMany({
        where: { ownerId: { not: "SYSTEM" }, owner: eligibleOwner() },
        include: { spaceObject: true },
      });
      // One opening per inhabited region. A quiet period follows both closure and natural collapse.
      const occupied = events.map((e) => e.spaceObject);
      const colonies = [...new Set(worlds.map((p) => p.ownerId))];
      if (!colonies.length || occupied.length >= colonies.length) return;
      const objects = await tx.spaceObject.findMany({ select: { x: true, y: true, type: true } });
      for (const p of worlds) {
        if (occupied.length >= colonies.length) break;
        if (occupied.some((o) => distance(p.spaceObject, o) < 60)) continue;
        for (let i = 0; i < 80; i++) {
          const x = p.spaceObject.x + randomInt(-34, 35),
            y = p.spaceObject.y + randomInt(-34, 35);
          const d = distance({ x, y }, p.spaceObject);
          if (
            d < 18 ||
            d > 34 ||
            occupied.some((o) => distance({ x, y }, o) < 72) ||
            objects.some((o) => distance(o, { x, y }) < (o.type === "STAR" ? 12 : 4))
          )
            continue;
          const name = names[randomInt(names.length)] + " Rift " + randomInt(100, 1000);
          const startTier = tierForRoll(randomInt(100));
          const signature = randomInt(1, 1000000);
          const warning = startTier === 3 ? 2 * hour : (3 - startTier) * stageLength;
          const event = await tx.spaceObject.create({
            data: {
              name,
              x,
              y,
              type: "WORMHOLE",
              titanium: 0,
              silicate: 0,
              isotope: 0,
              wormhole: {
                create: {
                  startTier,
                  signature,
                  threatLevel: startTier,
                  openedAt: now,
                  lastTickAt: now,
                  nextWaveAt: new Date(+now + warning),
                },
              },
            },
          });
          occupied.push(event);
          const nearby = new Set(
            worlds.filter((w) => distance(w.spaceObject, event) <= 60).map((w) => w.ownerId),
          );
          for (const id of nearby)
            await tell(
              tx,
              id,
              name + " has opened",
              `Level ${startTier} · ${profile(signature, startTier).pool} Flux. First raid window in ${warning / hour} hours. Check the counterattacks before sending warships. Attack protection covers your planets only.`,
              event,
            );
          break;
        }
      }
    },
    { timeout: 30000 },
  );
}

export async function lockRift(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Wormhole" WHERE id=${id} FOR UPDATE`;
  return tx.wormhole.findUnique({ where: { id }, include: { spaceObject: true } });
}

async function sendHome(tx: Tx, id: string, now: Date, userId?: string) {
  const fleets = await tx.fleetMovement.findMany({
    where: { targetId: id, userId, status: { in: ["HOLDING", "EN_ROUTE"] } },
  });
  for (const fleet of fleets) {
    const flight = Math.max(0, Math.min(+now, +fleet.arrivalTime) - +fleet.startTime);
    await tx.fleetMovement.update({
      where: { id: fleet.id },
      data: { status: "RETURNING", arrivalTime: now, returnArrivalTime: new Date(+now + flight) },
    });
  }
  return fleets.map((fleet) => fleet.userId);
}

async function impact(tx: Tx, raid: RiftRaid, rift: Place, now: Date) {
  await tx.$queryRaw`SELECT id FROM "Planet" WHERE id=${raid.targetId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "PlanetShip" WHERE "planetId"=${raid.targetId} ORDER BY id FOR UPDATE`;
  const p = await tx.planet.findUnique({
    where: { id: raid.targetId },
    include: { ships: true, buildings: true, spaceObject: true },
  });
  let result: "CANCELLED" | "RAIDED" | "REPELLED" = "CANCELLED";
  if (p && p.ownerId === raid.ownerId && !(await protectionUntil(p.ownerId, tx, now))) {
    const defense = p.buildings.find((b) => b.type === "PLANETARY_DEFENSE")?.level ?? 0;
    const military = p.ships.filter((s) => s.count > 0 && spec(s.type)?.offense > 0);
    const power = defensePower(military, defense);
    result = power >= raid.strength ? "REPELLED" : "RAIDED";
    const defenderShipsBefore = military.map(({type,count}) => ({type,count}));
    const defenderShipsAfter = Object.fromEntries(defenderShipsBefore.map(s=>[s.type,s.count]));
    let lost;
    let message = `Incoming strength ${raid.strength}. `;
    if (result === "RAIDED") {
      const fraction = 0.1 * (1 - power / raid.strength);
      await interruptOffers(tx,p.id,"Rift raid",true);
      const { spaceObject: s } = await ResourceService.sync(p.id, tx);
      const titanium = Math.floor(s.titanium * fraction),
        silicate = Math.floor(s.silicate * fraction),
        isotope = Math.floor(s.isotope * fraction);
      await tx.spaceObject.update({
        where: { id: p.id },
        data: {
          titanium: { decrement: titanium },
          silicate: { decrement: silicate },
          isotope: { decrement: isotope },
        },
      });
      lost = { titanium, silicate, isotope };
      for (const ship of military) {
        const count = Math.floor(ship.count * fraction);
        if (count)
          await tx.planetShip.update({ where: { id: ship.id }, data: { count: { decrement: count } } });
        await release(tx,p.id,ship.type,count);
        defenderShipsAfter[ship.type] -= count;
      }
      message += "The raid breached your defenses. Buildings are intact.";
    } else message += "Your garrison held without losses.";
    await tell(
      tx,
      p.ownerId,
      p.spaceObject.name + (result === "RAIDED" ? " raided by " : " repelled ") + rift.name,
      message, rift, { planet: p.spaceObject, outcome: result, lost, defenderShipsBefore, defenderShipsAfter, totalDefenderDefense: Math.floor(power) },
    );
  } else if (p && p.ownerId === raid.ownerId) {
    await tell(
      tx, raid.ownerId, "Raid cancelled · " + p.spaceObject.name,
      "Your protection prevented the raid. No ships or resources were lost.",
      rift, { planet: p.spaceObject, outcome: result },
    );
  }
  await tx.riftRaid.update({ where: { id: raid.id }, data: { result } });
}

async function tick(tx: Tx, id: string, now: Date, recall?: string) {
  const r = await lockRift(tx, id);
  if (!r || r.isClosed) return false;
  if (
    recall &&
    !(await tx.fleetMovement.findFirst({
      where: { userId: recall, targetId: id, status: { in: ["HOLDING", "EN_ROUTE"] } },
    }))
  )
    return false;
  if (recall) now = new Date();
  const opened = clock(r);
  const until = Math.min(+now, opened + life);
  if (until < +r.lastTickAt) return false;
  r.spaceObject.name = riftLabel(r.spaceObject.name);
  const { name } = r.spaceObject;
  // Claims are serialized with normal arrivals by the wormhole lock. A recall
  // between worker passes cannot skip a fight already due.
  await tx.fleetMovement.updateMany({
    where: {
      targetId: id,
      status: "EN_ROUTE",
      missionType: "HOLD",
      arrivalTime: { lte: new Date(until) },
    },
    data: { status: "HOLDING" },
  });
  const held = await tx.fleetMovement.findMany({
    where: { targetId: id, status: "HOLDING" },
    include: { ships: true },
  });
  const prior = await tx.riftContribution.findMany({ where: { wormholeId: id } });
  const result = simulate({ rift: r, fleets: held, entries: prior }, until);
  const { entries, closed, level } = result;
  const rules = profile(r.signature, level);
  if (result.fights.length) {
    const changes = new Map(result.fleets.map((f) => [f.id, f.ships]));
    const defeated = new Set<string>();
    for (const f of held) {
      const after = changes.get(f.id)!;
      for (const row of f.ships) {
        const count = after.find((s) => s.type === row.type)?.count ?? 0;
        if (row.count <= count) continue;
        await tx.fleetShip.update({ where: { id: row.id }, data: { count } });
        await release(tx, f.originId, row.type, row.count - count);
      }
      if (f.ships.length && !after.some((s) => s.count)) {
        await tx.fleetMovement.update({ where: { id: f.id }, data: { status: "COMPLETED" } });
        defeated.add(f.userId);
      }
    }
    const battles = [
      ...(r.battles as unknown as Battle[]),
      ...result.fights.map((f) => f.report),
    ].slice(-30);
    await tx.wormhole.update({ where: { id }, data: { battles, garrison: result.garrison } });
    for (const userId of defeated) {
      if (closed && entries.some((e) => e.userId === userId)) continue;
      await tell(
        tx,
        userId,
        name + " · Fleet destroyed",
        "Your deployed fleet was destroyed. " +
          (Object.keys(result.garrison).length
            ? "Enemy survivors hold the rift. Clear them to continue."
            : "Check the battle log before sending reinforcements."),
        r.spaceObject,
      );
    }
  }
  const pending = await tx.riftRaid.findMany({ where: { wormholeId: id, result: null } });
  for (const raid of pending) {
    if (+raid.arrivesAt < (closed ?? until + 1) && +raid.arrivesAt < opened + life)
      await impact(tx, raid, r.spaceObject, now);
  }
  const done = closed !== null || until >= opened + life;
  const payouts = closed !== null ? prizes(entries, rules.pool, r.signature < 0) : [];
  if (held.length || done)
    for (const e of entries) {
      const reward = payouts.find((a) => a.userId === e.userId)?.reward ?? 0;
      const data = {
        combat: e.combat ?? 0,
        minutes: e.minutes,
        work: e.work,
        strengthMinutes: e.strengthMinutes,
        reward,
        closedAt: closed !== null ? new Date(closed) : null,
        tier: closed !== null ? level : null,
        solo: closed !== null && entries.length === 1,
      };
      await tx.riftContribution.upsert({
        where: { wormholeId_userId: { wormholeId: id, userId: e.userId } },
        create: { wormholeId: id, userId: e.userId, ...data },
        update: data,
      });
      if (reward)
        await tx.user.update({ where: { id: e.userId }, data: { flux: { increment: reward } } });
      if (done)
        await tell(
          tx,
          e.userId,
          name + (closed !== null ? " sealed · +" + reward + " Flux" : " dissipated"),
          closed !== null
            ? `Threat ${level} sealed by ${entries.length} ${entries.length === 1 ? "commander" : "commanders"}. You supplied ${(100 * e.work).toFixed(2)}% of the effort. ${reward} Flux credited. Outstanding raids cancelled.`
            : "The rift expired before closure. Fleets are returning and outstanding raids were cancelled. No Flux was awarded.",
          r.spaceObject,
          { ended: true, reward },
        );
    }
  if (done) {
    if (closed !== null) await closure(tx, r.spaceObject, r.openedAt, now, level, entries);
    const cancelled = await tx.riftRaid.updateManyAndReturn({
      where: { wormholeId: id, result: null },
      data: { result: "CANCELLED" },
      select: { ownerId: true, targetId: true },
    });
    // A closure also matters to commanders who never reached the site and
    // defenders who were warned of a raid. Contributors already got a summary.
    const returning = new Set(await sendHome(tx, id, now));
    const notified = new Set(entries.map((e) => e.userId));
    for (const { ownerId, targetId } of cancelled) {
      if (notified.has(ownerId)) continue;
      const planet = await tx.planet.findFirst({
        where: { id: targetId, ownerId },
        select: { spaceObject: true },
      });
      if (!planet) continue;
      await tell(
        tx,
        ownerId,
        "Raid cancelled · " + planet.spaceObject.name,
        "The rift closed before impact. No ships or resources were lost." +
          (returning.has(ownerId) ? " Your fleet is returning home." : ""),
        r.spaceObject,
        { planet: planet.spaceObject, ended: true, outcome: "CANCELLED" },
      );
      notified.add(ownerId);
    }
    for (const ownerId of returning) {
      if (notified.has(ownerId)) continue;
      await tell(
        tx,
        ownerId,
        name + " · Fleet recalled",
        "The rift closed before your fleet could contribute. Your ships are returning home.",
        r.spaceObject,
        { ended: true },
      );
    }
    await tx.wormhole.update({
      where: { id },
      data: {
        seal: result.progress,
        isClosed: true,
        closedAt: now,
        threatLevel: level,
        nextWaveAt: null,
      },
    });
    return true;
  }
  if (recall) await sendHome(tx, id, now, recall);
  let nextWaveAt = r.nextWaveAt ?? new Date(opened + 2 * stageLength);
  if (level !== r.threatLevel || (rules.wave && +nextWaveAt <= until)) {
    const worlds = await tx.planet.findMany({
      where: { ownerId: { not: "SYSTEM" }, owner: eligibleOwner() },
      include: { spaceObject: true },
    });
    const nearby = worlds.filter((p) => distance(p.spaceObject, r.spaceObject) <= rules.radius);
    const protectedIds = await protectedOwners(
      tx,
      nearby.map((p) => p.ownerId),
      now,
    );
    const near = nearby.filter((p) => !protectedIds.has(p.ownerId));
    if (level !== r.threatLevel)
      for (const owner of new Set(near.map((p) => p.ownerId))) {
        await tell(
          tx,
          owner,
          name + " · " + rules.name,
          `Threat ${level}/5. Your colonies within ${rules.radius} ly are in range. ${level === 2 ? "Raids begin at threat level 3." : "Check Rifts for incoming raids."}`,
          r.spaceObject,
        );
      }
    if (rules.wave && +nextWaveAt <= until) {
      const recent = await tx.riftRaid.findMany({
        where: { launchedAt: { gt: new Date(+now - life) } },
        orderBy: { launchedAt: "asc" },
      });
      const lastOwner = new Map(recent.map((a) => [a.ownerId, +a.launchedAt]));
      const lastWorld = new Map(recent.map((a) => [a.targetId, +a.launchedAt]));
      const target = near
        .filter((p) => (lastOwner.get(p.ownerId) ?? 0) <= +now - 6 * hour)
        .sort(
          (a, b) =>
            (lastOwner.get(a.ownerId) ?? 0) - (lastOwner.get(b.ownerId) ?? 0) ||
            (lastWorld.get(a.id) ?? 0) - (lastWorld.get(b.id) ?? 0),
        )[0];
      if (target) {
        const travel = 30 + Math.round(distance(target.spaceObject, r.spaceObject));
        const raid = await tx.riftRaid.create({
          data: {
            wormholeId: id,
            targetId: target.id,
            ownerId: target.ownerId,
            launchedAt: now,
            arrivesAt: new Date(+now + travel * minute),
            strength: rules.wave,
          },
        });
        await tell(
          tx,
          target.ownerId,
          "Incoming raid · " + target.spaceObject.name,
          `${name} dispatched a fleet with ${rules.wave} strength. Keep combat ships at home, upgrade Planetary Defense or seal the rift to stop it.`,
          r.spaceObject,
          { planet: target.spaceObject, arrivesAt: raid.arrivesAt },
        );
      }
      nextWaveAt = new Date(+now + rules.interval * hour);
    }
  }
  await tx.wormhole.update({
    where: { id },
    data: { seal: result.progress, threatLevel: level, nextWaveAt, lastTickAt: now },
  });
  return true;
}
export async function advanceRifts(now = new Date()) {
  const open = await prisma.wormhole.findMany({ where: { isClosed: false } });
  if (!open.length) return;
  // Idle openings only need processing at a transition, wave or impact.
  const [held, due] = await Promise.all([
    prisma.fleetMovement.findMany({
      where: { targetId: { in: open.map((r) => r.id) }, status: "HOLDING" },
      select: { targetId: true },
    }),
    prisma.riftRaid.findMany({
      where: { result: null, arrivesAt: { lte: now } },
      select: { wormholeId: true },
    }),
  ]);
  const active = new Set([...held.map((f) => f.targetId), ...due.map((r) => r.wormholeId)]);
  const failures: unknown[] = [];
  for (const r of open) {
    if (
      !active.has(r.id) &&
      stage(clock(r), +now) === r.threatLevel &&
      +now < clock(r) + life &&
      (!r.nextWaveAt || +r.nextWaveAt > +now)
    )
      continue;
    try {
      await prisma.$transaction((tx) => tick(tx, r.id, now), { timeout: 30000 });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw failures[0];
}
export async function withdraw(id: string, userId: string, outer?: CommandTx) {
  return command(outer, (tx) => tick(tx, id, new Date(), userId), { timeout: 30000 });
}
