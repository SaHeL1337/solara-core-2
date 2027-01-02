import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import express from "express";
import { chromium, type Browser, type Page, type Locator } from "playwright";
import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";
import app from "../../app";
import { browserSession, clearSessions, hasSession } from "../identity";
import { prisma } from "../../lib/prisma";
import { jobService } from "../../modules/jobs/job.service";

// A closed browser socket does not cancel an Express handler's database reads.
// Keep the real handler promises until teardown, including on client disconnect.
const stateRequests: Promise<unknown>[] = [];
vi.mock(import("../../modules/users/users.controller"), async (original) => {
  const controller = await original();
  return {
    ...controller,
    getUserState(req, res) {
      const request = controller.getUserState(req, res);
      stateRequests.push(
        request.catch((error) => {
          errors.push(error instanceof Error ? error.stack ?? error.message : String(error));
          if (!res.headersSent && !res.destroyed) res.sendStatus(500);
        }),
      );
      return request;
    },
  };
});

export async function drainStateRequests() {
  clearSessions();
  await Promise.all(stateRequests.splice(0));
}

// Only loopback URLs reach the local app. No traffic goes to the live game or Clerk.
const errors: string[] = [];
let browser: Browser;
let server: ReturnType<typeof app.listen>;
let origin: string;
let bundle: string;
const clients: Page[] = [];

beforeAll(async () => {
  const frontend = resolve("../frontend");
  bundle = await mkdtemp(join(tmpdir(), "solara-browser-"));
  execFileSync(process.execPath, ["tests/browser/build.mjs", bundle], {
    cwd: frontend,
    stdio: "inherit",
  });
  const host = express();
  host.use("/api", (req, res, next) => {
    if (!hasSession(req.get("authorization"))) return res.sendStatus(401);
    next();
  });
  host.use(app);
  host.use("/api", (_req, res) => {
    res.sendStatus(404);
  });
  host.use(express.static(bundle), express.static(join(frontend, "public")));
  host.get(/.*/, (_req, res) => res.sendFile(join(bundle, "index.html")));
  server = host.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing loopback server port");
  origin = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch();
});

afterEach(async ({ task }) => {
  const dir = resolve("test-results", task.name.replace(/[^a-z0-9]+/gi, "-"));
  try {
    if (task.result?.state === "fail" || errors.length) {
      await mkdir(dir, { recursive: true });
      await Promise.all(
        clients.map(async (page, i) => {
          if (page.isClosed()) return;
          await writeFile(
            join(dir, i + ".txt"),
            page.url() + "\n" + errors.join("\n") + "\n" + (await page.locator("body").innerText()),
          );
          await page.screenshot({ path: join(dir, i + ".png"), fullPage: true, timeout: 4000 });
        }),
      );
    }
  } finally {
    try {
      await Promise.all(clients.splice(0).map((page) => page.context().close()));
    } finally {
      await drainStateRequests();
      vi.useRealTimers();
      expect(errors.splice(0)).toEqual([]);
    }
  }
});

afterAll(async () => {
  await browser?.close();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (bundle) await rm(bundle, { recursive: true, force: true });
});

export async function player(id: string, width = 1366) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width, height: width < 600 ? 844 : 960 },
    hasTouch: width < 600,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  await context.route(
    (url) => url.origin !== origin,
    (route) => {
      errors.push("Unexpected external request " + route.request().url().split("?")[0]);
      return route.abort();
    },
  );
  await context.addInitScript((token) => {
    if (!sessionStorage.getItem("initialized")) {
      sessionStorage.setItem("test-session", token);
      sessionStorage.setItem("initialized", "1");
    }
  }, browserSession(id));
  const page = await context.newPage();
  clients.push(page);
  page.setDefaultTimeout(7500);
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("response", (response) => {
    if (response.status() >= 400)
      errors.push(response.status() + " " + new URL(response.url()).pathname);
  });
  return page;
}

export const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });
export async function submit(page: Page, path: string, action: () => Promise<unknown>) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/" + path,
    ),
    action(),
  ]);
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}
export async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  const clipped = await page
    .locator(".game-space, .battle-plan, .fleet-options")
    .evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
    );
  expect(clipped, "Unexpected horizontal scrolling at " + page.url()).toEqual([]);
}

// Advance to the deadlines created by real player orders. Never set their
// status, inventory or result in the fixture. The worker must settle them.
export async function advance(date: Date) {
  const now = new Date(Math.max(Date.now(), +date + 10));
  vi.setSystemTime(now);
  await Promise.all(clients.map((page) => page.clock.setFixedTime(now)));
}
export async function arrive(
  id: string,
  leg: "arrivalTime" | "operateAt" | "returnArrivalTime" = "arrivalTime",
) {
  const fleet = await prisma.fleetMovement.findUniqueOrThrow({ where: { id } });
  const deadline = fleet[leg];
  if (!deadline) throw Error("No " + leg + " for " + fleet.missionType);
  await advance(deadline);
  await jobService.processFleetMovements();
}
export const stock = (id: string) => prisma.spaceObject.findUniqueOrThrow({ where: { id } });
export async function inventory(planetId: string, type: string) {
  return (
    (await prisma.planetShip.findUnique({ where: { planetId_type: { planetId, type } } }))?.count ??
    0
  );
}

// Pause a single local lookup to exercise loading states without changing the response.
export async function pendingTarget(page: Page, path: string, check: () => Promise<void>) {
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const match = (url: URL) => url.origin === origin && url.pathname === "/api/map/target";
  await page.route(
    match,
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await Promise.all([
      page.waitForRequest((request) => match(new URL(request.url()))),
      page.goto(path),
    ]);
    await check();
  } finally {
    resume();
  }
}
