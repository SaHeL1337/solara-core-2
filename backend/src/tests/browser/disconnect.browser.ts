import { expect, it, vi } from "vitest";
import * as users from "../../modules/users/users.service";
import { drainStateRequests, player } from "./game";
import { colony } from "../colony";

it("drains a disconnected player's state read before the next database reset", async () => {
  await colony("Helios", "Aster", 10);
  const page = await player("Aster");
  const read = users.playerState;
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  let started!: () => void;
  const pending = new Promise<void>((resolve) => (started = resolve));
  const spy = vi.spyOn(users, "playerState").mockImplementationOnce(async (...args) => {
    started();
    await blocked;
    return read(...args);
  });
  try {
    await page.goto("/dashboard");
    await pending;
    await page.close();
    let drained = false;
    const teardown = drainStateRequests().then(() => (drained = true));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(drained).toBe(false);
    release();
    await teardown;
    expect(drained).toBe(true);
  } finally {
    release();
    spy.mockRestore();
  }
});
