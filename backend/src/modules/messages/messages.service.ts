import { riftLabel } from "../rifts/labels";
import { prisma } from "../../lib/prisma";
import { profileKey } from "../users/names";
import { MessageCategory, Prisma } from "../../generated/prisma";
import { activityTag } from "./activity";

export const createMessage = async (params: {
  recipientId: string;
  senderId?: string;
  title: string;
  body: string;
  category?: MessageCategory;
  tags?: string[];
}) => {
  return await prisma.message.create({
    data: {
      recipientId: params.recipientId,
      senderId: params.senderId || "0",
      title: params.title,
      body: params.body,
      category: params.category || "SYSTEM",
      tags: params.tags || [],
    },
  });
};

const activity = { tags: { has: activityTag } };
const inbox = { NOT: activity };
const unread = { ...inbox, isRead: false };
export const folders = {
  inbox,
  activity,
  all: {},
  unread,
  defense: { tags: { has: "defense" } },
  combat: { OR: [{ category: "ATTACK" }, { tags: { has: "combat" } }] },
  conquest: { category: "CONQUEST" },
  scan: { tags: { has: "scan" } },
  mining: { category: "MINING" },
  trade: { tags: { has: "trade" } },
  freight: { tags: { has: "freight" } },
  wormhole: { tags: { has: "wormhole" } },
  progress: { tags: { has: "progress" } },
  system: { category: "SYSTEM" },
  explore: { category: "EXPLORE" },
  player: { category: "PLAYER" },
} satisfies Record<string, Prisma.MessageWhereInput>;
type Folder = keyof typeof folders;

export const getMessages = async (
  userId: string,
  options: {
    isRead?: boolean;
    category?: MessageCategory;
    tag?: string;
    limit?: number;
    offset?: number;
    folder?: Folder;
    before?: { createdAt: Date; id: string };
  } = {},
) => {
  const { before, folder = "inbox" } = options;
  // Stable across new arrivals, tied timestamps, and deletion of the last row.
  const where: Prisma.MessageWhereInput = {
    recipientId: userId,
    // Historical receipts keep their original read flag in storage.
    ...(options.isRead === false ? unread : {}),
    category: options.category,
    tags: options.tag ? { has: options.tag } : undefined,
    AND: [folders[folder], ...(options.isRead === true ? [{ OR: [activity, { isRead: true }] }] : [])],
    ...(before && {
      OR: [
        { createdAt: { lt: before.createdAt } },
        { createdAt: before.createdAt, id: { lt: before.id } },
      ],
    }),
  };

  const rows = await prisma.message.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: options.limit ?? 50,
    skip: options.offset ?? 0,
  });

  // Old reports sometimes recorded only the commander's display name. Only
  // link a unique match that was already active when the report was made.
  const legacy = new Set<string>();
  const legacyAttackers = new Set<string>();
  const keys = new Set<string>();
  const roles = ["attacker", "defender", "partner", "owner", "commander"];
  const bodies = rows.map((row) => {
    if (!row.body.startsWith("{")) return;
    try {
      const data = JSON.parse(row.body);
      if (data.type === "PLANET_UNDER_SIEGE" && typeof data.attackerId === "string")
        legacyAttackers.add(data.attackerId);
      for (const role of roles) if (typeof data[role]?.key === "string") keys.add(data[role].key);
      if (Array.isArray(data.helpers))
        for (const h of data.helpers) if (typeof h?.key === "string") keys.add(h.key);
      if (data.type === "SCAN_DETECTED" && typeof data.commander === "string")
        legacy.add(data.commander);
      if (data.type === "SIEGE_REPORT" && Array.isArray(data.helpers))
        for (const name of data.helpers) if (typeof name === "string") legacy.add(name);
      return data;
    } catch {
      return;
    }
  });
  legacy.delete("Commander");
  const ids = [
    ...new Set(
      [...rows.map((r) => r.senderId), ...legacyAttackers].filter(
        (id) => id !== "0" && id !== "SYSTEM",
      ),
    ),
  ];
  // A defeated or deleted commander no longer has a profile. Preserve their
  // name at the time of the event, and check links once for the whole page.
  const users =
    ids.length || legacy.size || keys.size
      ? await prisma.$queryRaw<
          { id: string; displayName: string | null; riftJoinedAt: Date }[]
        >`SELECT id, "displayName", "riftJoinedAt" FROM "User"
    WHERE id <> 'SYSTEM' AND "isSetupComplete" AND NOT "isDefeated"
    AND (id = ANY(${ids}::text[]) OR "displayName" = ANY(${[...legacy]}::text[])
      OR left(encode(sha256(convert_to(id,'UTF8')), 'hex'),32) = ANY(${[...keys]}::text[]))`
      : [];
  const active = new Set(users.map((u) => profileKey(u.id)));
  const profile = (u: (typeof users)[number]) => ({
    key: profileKey(u.id),
    name: u.displayName || "Commander",
  });
  return rows.map(({ senderId, recipientId, ...row }, i) => {
    const sender = users.find((u) => u.id === senderId);
    const resolve = (name: unknown) => {
      if (
        name &&
        typeof name === "object" &&
        "key" in name &&
        "name" in name &&
        !active.has(String(name.key))
      )
        return name.name;
      if (typeof name !== "string" || !legacy.has(name)) return name;
      const matches = users.filter(
        (u) => u.displayName === name && u.riftJoinedAt <= row.createdAt,
      );
      return matches.length === 1 ? profile(matches[0]) : name;
    };
    const data = bodies[i];
    // Preserve player mail and planet names. Do not replace tokens in raw JSON,
    // where identifiers, links and tags still use the original terminology.
    if (row.category !== "PLAYER" && (senderId === "0" || senderId === "SYSTEM")) {
      const rift = row.tags.includes("wormhole") || (typeof data?.type === "string" && data.type.startsWith("WORMHOLE_"));
      if (rift) {
        const site = data?.origin ?? data?.target;
        if (site && data.wormholeId && site.id === data.wormholeId && typeof site.name === "string")
          site.name = riftLabel(site.name);
        const planet = data?.origin && data.target?.name;
        if (typeof planet === "string" && row.title.includes(planet)) {
          row.title = row.title.split(planet).map(riftLabel).join(planet);
        } else {
          row.title = riftLabel(row.title);
        }
        if (!data) row.body = riftLabel(row.body);
      }
      if (data && (rift || data.type === "TRADE_CANCELLED")) {
        if (typeof data.message === "string") data.message = riftLabel(data.message);
        row.body = JSON.stringify(data);
      }
    }
    if ((legacy.size || keys.size || legacyAttackers.size) && data) {
      if (data.type === "PLANET_UNDER_SIEGE" && data.attackerId) {
        const attacker = users.find((u) => u.id === data.attackerId);
        if (attacker) data.attacker = profile(attacker);
        delete data.attackerId;
      }
      for (const role of roles) if (data[role]) data[role] = resolve(data[role]);
      if (Array.isArray(data.helpers)) data.helpers = data.helpers.map(resolve);
      row.body = JSON.stringify(data);
    }
    // Already-open tabs still use the old system marker. Never expose a login ID.
    return {
      ...row,
      isRead: row.isRead || row.tags.includes(activityTag),
      senderId: sender ? profileKey(sender.id) : "0",
      sender: sender ? profile(sender) : null,
    };
  });
};

export async function summary(recipientId: string) {
  const [count, latest] = await prisma.$transaction([
    prisma.message.count({ where: { recipientId, ...unread } }),
    prisma.message.findFirst({
      where: { recipientId, ...inbox },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true },
    }),
  ]);
  return { unread: count, latest: latest?.id ?? null };
}

export function readFolder(recipientId: string, folder: Folder, through: Date) {
  return prisma.message.updateMany({
    where: { recipientId, ...unread, createdAt: { lte: through }, AND: [folders[folder]] },
    data: { isRead: true },
  });
}

export const markAsRead = async (userId: string, messageId: string) => {
  return await prisma.message.updateMany({
    where: { id: messageId, recipientId: userId, ...unread },
    data: { isRead: true },
  });
};

export const deleteMessage = async (userId: string, messageId: string) => {
  return await prisma.message.deleteMany({
    where: { id: messageId, recipientId: userId },
  });
};
