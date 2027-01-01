-- Existing offers and deliveries retain their current prices and reservations.
ALTER TABLE "MarketOffer"
  ADD COLUMN IF NOT EXISTS "listingId" TEXT,
  ADD COLUMN IF NOT EXISTS "initialGive" INTEGER,
  ADD COLUMN IF NOT EXISTS "initialWant" INTEGER;
