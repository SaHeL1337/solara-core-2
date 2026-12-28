import { Client } from "pg";
import { setTimeout as sleep } from "node:timers/promises";

// Docker can restart existing containers in parallel at boot, before Compose
// dependency checks run. Delay both HTTP traffic and first-tick work until ready.
export async function waitForDatabase() {
  let delay = 1000;
  for (;;) {
    const probe = new Client({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
      query_timeout: 5000,
    });
    try {
      await probe.connect();
      await probe.query("SELECT 1");
      return;
    } catch {
      console.warn("Waiting for PostgreSQL before starting");
    } finally {
      await probe.end().catch(() => undefined);
    }
    await sleep(delay);
    delay = Math.min(delay * 2, 15000);
  }
}
