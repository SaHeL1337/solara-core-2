import { appearances } from "./career";
import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../middleware/auth";
import { categories, feed, hall, periods, recap, report, sections } from "./read";

const router = Router();
function get(path: string, handler: (req: Request, res: Response) => Promise<unknown>) {
  router.get(path, (req, res, next) => {
    handler(req, res).catch(next);
  });
}
router.use(requireAuth, (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
function option<T extends string>(items: readonly T[], value: unknown) {
  return items.find((i) => i === value);
}
get("/", async (req, res) => {
  const viewer = (req as any).auth.userId,
    local = req.query.near === "1";
  const section = option(sections, req.query.section ?? "all"),
    page = req.query.page ?? "0";
  if (!section || typeof page !== "string" || !/^\d{1,5}$/.test(page)) return res.sendStatus(400);
  const now = new Date();
  const [stories, summary] = await Promise.all([
    feed(viewer, section, local, +page, now),
    recap(viewer, local, now),
  ]);
  res.json({ ...stories, summary });
});
get("/hall", async (req, res) => {
  const category = option(categories, req.query.category ?? "battles"),
    period = option(periods, req.query.period ?? "all");
  if (!category || !period) return res.sendStatus(400);
  res.json({ rows: await hall(category, period) });
});
get("/brief", async (req, res) => {
  const viewer = (req as any).auth.userId;
  const now = new Date();
  const [all, near] = await Promise.all([
    feed(viewer, "all", false, 0, now),
    feed(viewer, "all", true, 0, now),
  ]);
  res.json({ rows: all.rows.slice(0, 3), near: near.rows[0]?.publish ?? null });
});
get("/commander/:key", async (req, res) => {
  const page = req.query.page ?? "0";
  if (!/^[a-f0-9]{32}$/.test(req.params.key) || typeof page !== "string" || !/^\d{1,5}$/.test(page))
    return res.sendStatus(400);
  res.json(await appearances(req.params.key, +page));
});
get("/:id", async (req, res) => {
  const data = await report(req.params.id);
  if (!data) return res.sendStatus(404);
  res.json(data);
});
export default router;
