BEGIN;
CREATE TABLE IF NOT EXISTS "CommanderPresence" (
  "userId" text PRIMARY KEY REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  "lastSeen" timestamp(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS "UniverseRecord" (
  id integer PRIMARY KEY,
  peak integer NOT NULL
);
COMMIT;
