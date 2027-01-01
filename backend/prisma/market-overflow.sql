BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "MarketOffer"
  ADD COLUMN IF NOT EXISTS "makerOverflow" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "takerOverflow" integer NOT NULL DEFAULT 0;
COMMIT;
