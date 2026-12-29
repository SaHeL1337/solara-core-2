import { prisma } from "../lib/prisma";
import type { TestDatabase } from "./database";
import { assertTarget } from "./target";

export async function resetDatabase(expected: TestDatabase) {
  assertTarget(expected);
  if (process.env.DATABASE_URL !== expected.url) throw Error("Test database URL changed");
  // Check the actual connection inside the same transaction as the reset.
  // This also catches a cached client that predates the test configuration.
  await prisma.$transaction(async (tx) => {
    const [target] = await tx.$queryRaw<{ name: string; role: string; marker: string | null }[]>`
      SELECT current_database() AS name, current_user AS role,
        current_setting('solara.test_run', true) AS marker`;
    if (
      target.name !== expected.name ||
      target.role !== "solara_test" ||
      target.marker !== expected.marker
    )
      throw Error("Refusing to reset an unverified database");
    await tx.$executeRaw`
      DO $reset$
      DECLARE tables text;
      BEGIN
        SELECT string_agg(format('%I.%I',schemaname,tablename), ', ') INTO tables
          FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
        EXECUTE 'TRUNCATE ' || tables || ' RESTART IDENTITY';
      END $reset$`;
  });
}
