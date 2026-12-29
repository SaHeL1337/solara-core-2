BEGIN;
ALTER TABLE "SolarSystem" ADD COLUMN IF NOT EXISTS development DOUBLE PRECISION NOT NULL DEFAULT 0,
                          ADD COLUMN IF NOT EXISTS "sampledAt" TIMESTAMP(3);
CREATE TABLE IF NOT EXISTS "RegionSample" (at TIMESTAMP(3) PRIMARY KEY, production DOUBLE PRECISION NOT NULL);
ALTER TABLE "SpaceObject" ADD COLUMN IF NOT EXISTS "regionStage" INTEGER NOT NULL DEFAULT 0,
                          ADD COLUMN IF NOT EXISTS "reinforceAt" TIMESTAMP(3),
                          ADD COLUMN IF NOT EXISTS bulwarks INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "SpaceObject_reinforceAt_idx" ON "SpaceObject" ("reinforceAt");
ALTER TABLE "FleetMovement" ADD COLUMN IF NOT EXISTS encounter TEXT,
                            ADD COLUMN IF NOT EXISTS "encounterStage" INTEGER NOT NULL DEFAULT 0,
                            ADD COLUMN IF NOT EXISTS "encounterFlux" INTEGER;
COMMIT;
