-- Additive, safe for existing sites, fleets and discoveries.
BEGIN;
ALTER TABLE "SpaceObject" ADD COLUMN IF NOT EXISTS "leadOwnerId" TEXT,
                          ADD COLUMN IF NOT EXISTS "publicAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "SpaceObject_leadOwnerId_key" ON "SpaceObject" ("leadOwnerId");
COMMIT;
