import { expeditionStats } from "../frontier/voyages";
import { career } from "../chronicle/career";
import { prisma } from "../../lib/prisma";
import { profileKey } from "./names";
import { profileScores } from "../statistics/highscores";

export async function commanderProfile(viewer: string, key?: string) {
  let id = viewer;
  if (key) {
    if (!/^[a-f0-9]{32}$/.test(key)) return null;
    const [match] = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "User" WHERE left(encode(sha256(convert_to(id,'UTF8')), 'hex'),32)=${key} LIMIT 1`;
    if (!match) return null;
    id = match.id;
  }
  if (id === "SYSTEM") return null;
  const commander = await prisma.user.findFirst({
    where: { id, OR: [{ isSetupComplete: true }, { isDefeated: true }] },
    select: {
      displayName: true,
      isDefeated: true,
      riftJoinedAt: true,
      isNpc: true,
      playerClass: true,
      planets: {
        select: {
          id: true,
          planetType: true,
          spaceObject: { select: { name: true, x: true, y: true } },
        },
        orderBy: [{ spaceObject: { name: "asc" } }, { id: "asc" }],
      },
    },
  });
  if (!commander) return null;
  const publicId = profileKey(id);
  const [scores, records, voyages] = await Promise.all([
    commander.isDefeated ? [] : profileScores(id), career(publicId), expeditionStats(id),
  ]);
  return {
    key: publicId,
    joined: commander.riftJoinedAt.toISOString().slice(0, 10),
    defeated: commander.isDefeated,
    records:{...records,voyages},
    mine: id === viewer,
    name: commander.displayName || "Commander",
    npc: commander.isNpc,
    playerClass: commander.playerClass,
    planets: commander.planets.map(({ id, planetType, spaceObject }) => ({
      id,
      planetType,
      ...spaceObject,
    })),
    scores,
  };
}
