import { inject } from "vitest";
import type { TestDatabase } from "./database";

export function assertTarget(db: TestDatabase) {
  if (
    !db ||
    !/^solara_test_[a-f0-9]{20}$/.test(db.name) ||
    !/^[a-f0-9]{48}$/.test(db.marker) ||
    !/^postgresql:\/\/solara_test:[a-f0-9]{48}@127\.0\.0\.1:\d+\/solara_test_[a-f0-9]{20}$/.test(
      db.url,
    ) ||
    !db.url.endsWith("/" + db.name)
  )
    throw Error("Refusing to run without the disposable test database");
}

// This setup file must run before any imports of the Prisma singleton.
const db = inject("testDatabase");
assertTarget(db);
process.env.DATABASE_URL = db.url;
