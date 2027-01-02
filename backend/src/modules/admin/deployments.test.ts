import { expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../app";
import game from "../../config/game.json";
import { dashboard } from "./deployments";

const live = { commit: "a".repeat(40), build: 31, run: 100, attempt: 1, deployedAt: 12, secret: "hidden" };
const pending = { commit: "ebf1282" + "0".repeat(33), status: "awaiting", build: 33, run: 53221530664 };
const state = { live, pending, events: [{ ...pending, status: "failed" }] };

it("gates operational observations and returns an explicit empty snapshot without the mount", async () => {
  const path = "/api/admin/deployments";
  await request(app).get(path).expect(403);
  game.gameAdmins.push("test-user-buildings");
  try {
    const result = await request(app).get(path).expect(200);
    expect(result.body.live).toBeNull();
    expect(result.body.health.stale).toBe(true);
    expect(result.headers["cache-control"]).toContain("no-store");
  } finally {
    game.gameAdmins.pop();
  }
});

it("keeps live identity separate from workflow and diagnostic data", async () => {
  const time = Math.floor(Date.now() / 1000);
  const candidate = { ...pending, status: "testing" };
  const report = dashboard(state, { at: time, candidate }, null, { at: 1, checks: { db: "healthy" } });
  expect(report.live?.build).toBe(31);
  expect(report.pending?.build).toBe(33);
  expect(report.candidate).toBeNull();
  expect(report.health.stale).toBe(true);
  expect(JSON.stringify(report)).not.toContain("hidden");
  const fs = await import("node:fs/promises");
  const release = { build: 31, deployedAt: 12, summary: "Faster cargo delivery." };
  const read = vi.spyOn(fs.default, "readFile").mockResolvedValue(JSON.stringify({
    ...state, releases: [{ ...release, private: "hidden" }, { build: 33, log: "hidden" }],
  }));
  try {
    await request(app).get("/api/version").expect(200, { build: 31, deployedAt: 12, releases: [release] });
  } finally {
    read.mockRestore();
  }
});
