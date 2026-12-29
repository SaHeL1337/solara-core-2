import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import type { TestProject } from "vitest/node";

export type TestDatabase = { url: string; name: string; marker: string };
declare module "vitest" {
  export interface ProvidedContext {
    testDatabase: TestDatabase;
  }
}

// The only database used by Vitest is created here. No fallback to a developer's
// DATABASE_URL, including for schema creation. No persistent volume or fixed port.
export default async function setup(project: TestProject) {
  const name = "solara_test_" + randomBytes(10).toString("hex");
  const marker = randomBytes(24).toString("hex");
  const password = randomBytes(24).toString("hex");
  const docker = (...args: string[]) =>
    execFileSync("docker", args, { encoding: "utf8", timeout: 120000 }).trim();

  const container = docker(
    "run",
    "--rm",
    "-d",
    "--label",
    "solara.test=true",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-p",
    "127.0.0.1::5432",
    "-e",
    "POSTGRES_USER=solara_test",
    "-e",
    "POSTGRES_DB=" + name,
    "-e",
    "POSTGRES_PASSWORD=" + password,
    "postgres:15",
  );
  const stop = () => docker("stop", "-t", "2", container);
  try {
    const address = docker("port", container, "5432/tcp");
    if (!/^127\.0\.0\.1:\d+$/.test(address)) throw Error("Unexpected test database address");
    const url = "postgresql://solara_test:" + password + "@" + address + "/" + name;
    for (let i = 0; ; i++) {
      try {
        docker("exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "solara_test", "-d", name);
        break;
      } catch {
        if (i >= 60) throw Error("Disposable PostgreSQL failed to start");
        await sleep(250);
      }
    }
    // Set via docker exec inside the new container. A connection pointed at
    // any other database cannot satisfy the reset guard, even with a similar name.
    docker(
      "exec",
      container,
      "psql",
      "-U",
      "solara_test",
      "-d",
      name,
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `ALTER DATABASE "${name}" SET solara.test_run = '${marker}'`,
    );
    execFileSync("./node_modules/.bin/prisma", ["db", "push"], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: "inherit",
      timeout: 60000,
    });
    project.provide("testDatabase", { url, name, marker });
    return () => {
      stop();
    };
  } catch (error) {
    stop();
    throw error;
  }
}
