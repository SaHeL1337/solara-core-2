import { Request, Response, NextFunction } from "express";
import * as messages from "./messages.service";
import { MessageCategory } from "../../generated/prisma";

type Folder = keyof typeof messages.folders;
const validFolder = (value: unknown): value is Folder =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(messages.folders, value);

function endpoint(fn: (userId: string, req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { userId } = (req as Request & { auth: { userId: string } }).auth;
      await fn(userId, req, res);
    } catch (error) {
      next(error);
    }
  };
}

export const getMessages = endpoint(async (userId, req, res) => {
  const {
    isRead,
    category,
    tag,
    limit = "50",
    offset = "0",
    folder = "inbox",
    before,
    beforeId,
  } = req.query;
  if (
    !validFolder(folder) ||
    (category !== undefined &&
      !Object.values(MessageCategory).includes(category as MessageCategory)) ||
    (tag !== undefined && typeof tag !== "string") ||
    (isRead !== undefined && isRead !== "true" && isRead !== "false") ||
    typeof limit !== "string" ||
    !Number.isInteger(+limit) ||
    +limit < 1 ||
    +limit > 100 ||
    typeof offset !== "string" ||
    !Number.isSafeInteger(+offset) ||
    +offset < 0 ||
    +offset > 2147483647 ||
    ((before !== undefined || beforeId !== undefined) &&
      (typeof before !== "string" ||
        !Number.isFinite(Date.parse(before)) ||
        typeof beforeId !== "string" ||
        !beforeId))
  ) {
    res.status(400).json({ error: "Invalid message filter." });
    return;
  }
  res.json(
    await messages.getMessages(userId, {
      isRead: isRead === "true" ? true : isRead === "false" ? false : undefined,
      category: category as MessageCategory,
      tag,
      folder,
      limit: +limit,
      offset: +offset,
      before: before && beforeId ? { createdAt: new Date(before), id: beforeId } : undefined,
    }),
  );
});

export const summary = endpoint(async (userId, _req, res) => {
  res.json(await messages.summary(userId));
});

export const readFolder = endpoint(async (userId, req, res) => {
  const { folder, through } = req.body || {};
  if (
    !validFolder(folder) ||
    typeof through !== "string" ||
    !Number.isFinite(Date.parse(through))
  ) {
    res.status(400).json({ error: "Choose a folder and a message date." });
    return;
  }
  res.json(await messages.readFolder(userId, folder, new Date(through)));
});

export const markAsRead = endpoint(async (userId, req, res) => {
  await messages.markAsRead(userId, req.params.messageId);
  res.json({ success: true });
});

export const deleteMessage = endpoint(async (userId, req, res) => {
  await messages.deleteMessage(userId, req.params.messageId);
  res.json({ success: true });
});
