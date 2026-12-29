import { prisma } from "../lib/prisma";
import { lockGalaxy } from "../modules/map/sector.service";
import { core, homeLimit, radius, separated, starSites } from "../modules/map/galaxy";
import { chooseHome, addOutpost } from "../modules/map/settlement";
import type { Point } from "../modules/map/map.generator";
import type { Prisma } from "../generated/prisma";

// One conversion of the compact 32 ly grid. Never run on signup or worker start.
// Changes orbital slots, not the identity or contents of any existing world.
async function reshape(tx: Prisma.TransactionClient, apply: boolean) {
  await lockGalaxy(tx);
  await tx.$executeRaw`LOCK TABLE "SpaceObject", "Planet", "FleetMovement", "BotPilot" IN SHARE ROW EXCLUSIVE MODE`;
  const objects = await tx.$queryRaw<
    (Point & {
      id: string;
      type: string;
      name: string;
      systemId: string | null;
      owner: string | null;
      human: boolean;
      clear: boolean;
      available: boolean;
    })[]
  >`
    SELECT s.id,s.name,s.type::text,s.x,s.y,s."systemId",p."ownerId" AS owner,
       (p."ownerId"<>'SYSTEM' AND NOT u."isNpc") AS human,
       NOT EXISTS(SELECT FROM "PlanetShip" h WHERE h."planetId"=p.id AND h.count>0)
         AND NOT EXISTS(SELECT FROM "PlanetBuilding" b WHERE b."planetId"=p.id AND b.type='PLANETARY_DEFENSE' AND b.level>0) AS clear,
       NOT EXISTS(SELECT FROM "Conquest" c WHERE c."spaceObjectId"=p.id)
         AND NOT EXISTS(SELECT FROM "FleetMovement" f WHERE f."targetId"=p.id AND f.status<>'COMPLETED')
         AND NOT EXISTS(SELECT FROM "ScanReport" sc WHERE sc."planetId"=p.id) AS available
    FROM "SpaceObject" s LEFT JOIN "Planet" p ON p.id=s.id LEFT JOIN "User" u ON u.id=p."ownerId" ORDER BY s.id`;
  const stars = objects
    .filter((o) => o.type === "STAR")
    .sort((a, b) => radius(a, core) - radius(b, core));
  if (!stars.length || stars.some((s) => (s.x - core.x) % 32 || (s.y - core.y) % 32))
    throw Error("Expected the original compact grid. No changes made.");
  if (await tx.conquest.count({ where: { isActive: true } }))
    throw Error("Finish active sieges first.");
  const worlds = objects
    .filter((o) => o.type === "PLANET")
    .map((o) => {
      if (!o.systemId || !o.owner) throw Error("Unassigned planet");
      return { ...o, systemId: o.systemId, occupied: o.owner !== "SYSTEM" };
    });
  const residents = worlds.filter((p) => p.occupied);
  const old = new Map(stars.map((s) => [s.id, { x: s.x, y: s.y }]));
  const owners = new Map(residents.map((p) => [p.systemId, p]));
  if (owners.size !== residents.length) throw Error("Already shared");
  const anchors = stars.filter((s) => owners.get(s.id)?.human);
  const used: Point[] = [...anchors];
  const sites = starSites();
  const ordered = [...anchors, ...stars.filter((s) => !anchors.includes(s))];
  for (const star of ordered.slice(anchors.length)) {
    let site: Point;
    do {
      site = sites.next().value!;
    } while (!used.every((p) => radius(p, site) >= 32));
    Object.assign(star, site);
    used.push(star);
  }
  const byId = new Map(stars.map((s) => [s.id, s]));
  const local = (o: Point, systemId: string) => {
    const from = old.get(systemId)!,
      to = byId.get(systemId)!;
    return { x: o.x + to.x - from.x, y: o.y + to.y - from.y };
  };
  for (const p of worlds) Object.assign(p, local(p, p.systemId));

  // Pair the existing homes in the inner arms. Swap entire orbital slots so
  // every star keeps its planets and all settlement/fleet foreign keys survive.
  const guests = ordered.filter((s) => owners.has(s.id) && !anchors.includes(s));
  const settled = [...anchors];
  let joined = 0;
  function share(host: (typeof stars)[number]) {
    const orbit = worlds.filter((w) => w.systemId === host.id);
    while (guests.length && orbit.filter((w) => w.occupied).length < homeLimit(host)) {
      if (guests.length === 2 && orbit.filter((w) => w.occupied).length >= 2) break;
      const slot = chooseHome(host, orbit);
      if (!slot) break;
      const guest = guests.pop()!;
      const planet = owners.get(guest.id)!;
      const swap = worlds.find((w) => w.id === slot.id)!;
      const { x, y, systemId } = planet;
      Object.assign(planet, { x: swap.x, y: swap.y, systemId: swap.systemId });
      Object.assign(swap, { x, y, systemId, name: guest.name + " Outpost" });
      orbit[orbit.indexOf(swap)] = planet;
      joined++;
    }
  }
  for (const host of anchors) share(host);
  while (guests.length) {
    const host = guests.shift()!;
    settled.push(host);
    share(host);
  }
  for (const p of worlds) {
    if (!used.every((o) => separated(o, p))) throw Error("Planet overlap");
    used.push(p);
  }
  // Prefer existing belt offsets. Scatter deep-space hazards in the gaps near
  // their old parent, preserving even depleted deposits and active rifts.
  const others = objects
    .filter((o) => o.type !== "PLANET" && o.type !== "STAR")
    .sort((a, b) => Number(!!b.systemId) - Number(!!a.systemId));
  for (const o of others) {
    const parent =
      o.systemId ??
      stars.reduce((a, b) => (radius(o, old.get(a.id)!) <= radius(o, old.get(b.id)!) ? a : b)).id;
    const origin = byId.get(parent)!;
    let site = local(o, parent);
    for (let i = 0; ; i++) {
      const free = used.every((q) => separated(q, site));
      if (
        free &&
        (o.systemId ? radius(origin, site) <= 15 : stars.every((s) => radius(site, s) >= 14))
      )
        break;
      if (i >= 1000) throw Error("No safe location for " + o.type);
      const r = o.systemId ? 10 + (i % 5) : 15 + (i % 23);
      const angle = origin.y + i * 2.399963;
      site = {
        x: origin.x + Math.round(r * Math.cos(angle)),
        y: origin.y + Math.round(0.8 * r * Math.sin(angle)),
      };
    }
    Object.assign(o, site);
    used.push(o);
  }
  if (used.length !== objects.length) throw Error("Object count mismatch");
  const updates = [...stars, ...worlds, ...others].map(({ id, x, y, systemId, name }) => ({
    id,
    x,
    y,
    systemId,
    name,
  }));
  const moved =
    await tx.$executeRaw`UPDATE "SpaceObject" s SET x=u.x,y=u.y,"systemId"=u."systemId",name=u.name
    FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) u(id text,x int,y int,"systemId" text,name text)
    WHERE s.id=u.id`;
  if (moved !== objects.length) throw Error("Incomplete move");
  const targets =
    await tx.$executeRaw`UPDATE "FleetMovement" f SET "targetX"=s.x,"targetY"=s.y FROM "SpaceObject" s
    WHERE f."targetId"=s.id AND f.status<>'COMPLETED'`;
  await tx.$executeRaw`UPDATE "BotPilot" SET pending=NULL WHERE pending IS NOT NULL`;
  let added = 0;
  for (const s of settled) {
    if (worlds.some((w) => w.systemId === s.id && !w.occupied && w.clear)) continue;
    if (!(await addOutpost(tx, s))) throw Error("No space for an open world");
    added++;
  }
  const clashes =
    await tx.$queryRaw`SELECT 1 FROM "SpaceObject" a JOIN "SpaceObject" b ON b.id<>a.id
    AND b.x BETWEEN a.x-3 AND a.x+3 AND b.y BETWEEN a.y-3 AND a.y+3 LIMIT 1`;
  if (Array.isArray(clashes) && clashes.length) throw Error("Unclear orbital slot");
  console.log({
    apply,
    stars: stars.length,
    homes: owners.size,
    shared: joined,
    settled: settled.length,
    anchored: anchors.length,
    added,
    targets,
  });
  if (!apply) throw new PreviewComplete();
}
class PreviewComplete extends Error {}
prisma
  .$transaction((tx) => reshape(tx, process.argv[2] === "--apply"), { timeout: 45000 })
  .catch((e) => {
    if (!(e instanceof PreviewComplete)) {
      console.error(e);
      process.exitCode = 1;
    }
  })
  .finally(() => prisma.$disconnect());
