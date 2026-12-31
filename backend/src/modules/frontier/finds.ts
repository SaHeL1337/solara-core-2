import { reportFlags } from "../messages/activity";
import type { CommandTx } from "../../lib/command";
import { buildings, mines } from "../../config/balance";
import { materials } from "../mining/rules";
import { storageLimit } from "../resources/storage";

export async function creditDiscovery(tx: CommandTx, userId: string, flux: number) {
  await tx.user.update({ where: { id: userId }, data: { flux: { increment: flux } } });
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  await tx.frontierReward.upsert({
    where: { userId_day: { userId, day } },
    create: { userId, day, flux },
    update: { flux: { increment: flux } },
  });
}

export function mineFind(type: string, level: number, random = Math.random) {
  const index = mines.findIndex((k) => k === type);
  if (index < 0 || ![3, 6, 9].includes(level)) return;
  return {
    key: type + "-" + level,
    material: materials[index],
    flux: level === 3 || level === 9 ? 1 : 0,
    amount: level === 6 ? 200 + Math.floor(random() * 201) : 0,
  };
}

export type Find = { ownerId: string; planetId: string; type: string; level: number };
export async function grantFinds(tx: CommandTx, finds: Find[]) {
  // Each commander can claim a seam once across all colonies, including
  // simultaneous upgrades, auto-construction and captures.
  for (const { ownerId, planetId, type, level } of finds.sort((a, b) =>
    a.ownerId.localeCompare(b.ownerId),
  )) {
    const find = mineFind(type, level);
    if (!find || ownerId === "SYSTEM") continue;
    const { key, material, flux, amount } = find;
    const claim = await tx.user.updateMany({
      where: { id: ownerId, NOT: { mineFinds: { has: key } } },
      data: { mineFinds: { push: key } },
    });
    if (!claim.count) continue;
    if (flux) await creditDiscovery(tx, ownerId, flux);
    const p = await tx.planet.findUniqueOrThrow({
      where: { id: planetId },
      include: { spaceObject: true },
    });
    const { id, name, x, y } = p.spaceObject;
    const n = Math.max(0, Math.min(amount, storageLimit(p, material) - p.spaceObject[material]));
    if (n) await tx.spaceObject.update({ where: { id }, data: { [material]: { increment: n } } });
    const message =
      buildings[type as keyof typeof buildings].name +
      " reached level " +
      level +
      ". " +
      (flux
        ? "The crew recovered a data core worth 1 Flux."
        : "A rich seam yielded " +
          amount +
          " " +
          material +
          "." +
          (n < amount ? " Storage was full. " + (amount - n) + " lost." : ""));
    await tx.message.create({
      data: {
        recipientId: ownerId,
        senderId: "0",
        category: "MINING",
        ...reportFlags(["mining", "report"], n === amount),
        title: "Mine discovery · " + name,
        body: JSON.stringify({
          type: "FRONTIER",
          planet: { id, name, x, y },
          message,
          received: flux ? { flux } : { [material]: n },
        }),
      },
    });
  }
}
