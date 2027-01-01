-- Existing expeditions finish under the rules they launched with.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "Wormhole"
  ADD COLUMN IF NOT EXISTS "startTier" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "signature" integer NOT NULL DEFAULT -1,
  ADD COLUMN IF NOT EXISTS "seal" double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "garrison" jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "battles" jsonb NOT NULL DEFAULT '[]';
ALTER TABLE "Wormhole" ALTER COLUMN "signature" SET DEFAULT 0;
ALTER TABLE "RiftContribution" ADD COLUMN IF NOT EXISTS "combat" double precision NOT NULL DEFAULT 0;
COMMIT;
