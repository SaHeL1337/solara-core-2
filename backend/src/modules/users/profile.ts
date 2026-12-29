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
    where: { id, isSetupComplete: true, isDefeated: false },
    select: {
      displayName: true,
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
  return {
    key: profileKey(id),
    mine: id === viewer,
    name: commander.displayName || "Commander",
    npc: commander.isNpc,
    playerClass: commander.playerClass,
    planets: commander.planets.map(({ id, planetType, spaceObject }) => ({
      id,
      planetType,
      ...spaceObject,
    })),
    scores: await profileScores(id),
  };
}
