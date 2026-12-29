import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

// Imported only by Vitest. Existing single-user API tests share a fixture.
// Browser tests explicitly require a separate opaque session per context.
const sessions = new Map<string, string>();
let browserMode = false;
export const hasSession = (authorization?: string) => sessions.has(authorization ?? "");
export function clearSessions() {
  sessions.clear();
  browserMode = false;
}
export function browserSession(userId: string) {
  browserMode = true;
  const token = randomUUID();
  sessions.set("Bearer " + token, userId);
  return token;
}
export const requireAuth: RequestHandler = (req, res, next) => {
  const userId = browserMode ? sessions.get(req.get("authorization") ?? "") : "test-user-buildings";
  if (!userId) return res.sendStatus(401);
  Object.assign(req, { auth: { userId } });
  next();
};
