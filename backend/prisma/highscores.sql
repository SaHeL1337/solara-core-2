BEGIN;
CREATE TABLE IF NOT EXISTS "Highscore" (
  day date NOT NULL,
  "userId" text NOT NULL,
  "updatedAt" timestamp(3) NOT NULL,
  buildings bigint NOT NULL,
  units bigint NOT NULL,
  research bigint NOT NULL,
  planets integer NOT NULL,
  mining bigint NOT NULL,
  raids bigint NOT NULL,
  launches bigint NOT NULL,
  flux bigint NOT NULL,
  PRIMARY KEY (day, "userId")
);
CREATE INDEX IF NOT EXISTS "FleetMovement_startTime_idx" ON "FleetMovement"("startTime");
CREATE INDEX IF NOT EXISTS "RiftContribution_closedAt_idx" ON "RiftContribution"("closedAt");
COMMIT;
