import { setTimeout as sleep } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { waitForDatabase } from "./lib/database-ready";
import { upgradeProfiles } from "./modules/bots/profiles";
import { admit, tick } from "./modules/bots/scheduler";
import { botsEnabled } from "./modules/bots/universe";

async function start() {
  await waitForDatabase();
  if (!botsEnabled()) throw Error("Autonomous commanders disabled");
  await upgradeProfiles();
  let waiting = true,
    check = 0;
  for (;;) {
    if (waiting && Date.now() >= check) {
      if (await admit()) console.log("Commander roster registered");
      check = Date.now() + 10000;
    }
    const active = await tick();
    if (active) waiting = false;
    if (process.env.WORKER_HEARTBEAT) await writeFile(process.env.WORKER_HEARTBEAT, "ok");
    await sleep(active ? 150 : 1400);
  }
}
start().catch((e) => {
  console.error("Commander worker stopped", e.name, e.code);
  process.exit(1);
});
