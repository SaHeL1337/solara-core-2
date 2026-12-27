BEGIN;
ALTER TABLE "FleetMovement" ADD COLUMN IF NOT EXISTS "siegeId" TEXT, ADD COLUMN IF NOT EXISTS "targetOwner" TEXT, ADD COLUMN IF NOT EXISTS "guardUntil" TIMESTAMP(3);
ALTER TABLE "ShipQueue" ADD COLUMN IF NOT EXISTS "pausedAt" TIMESTAMP(3);
ALTER TABLE "Conquest" ADD COLUMN IF NOT EXISTS history JSONB NOT NULL DEFAULT '[]', ADD COLUMN IF NOT EXISTS losses INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS "lastStand" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ShipQueue" q SET "pausedAt"=NOW() FROM "Conquest" c WHERE c."spaceObjectId"=q."planetId" AND c."isActive" AND q.status='BUILDING' AND q."pausedAt" IS NULL;
UPDATE "FleetMovement" f SET "targetOwner"=p."ownerId" FROM "Planet" p WHERE f."targetId"=p.id AND f.status IN ('EN_ROUTE','HOLDING') AND f."targetOwner" IS NULL;
UPDATE "FleetMovement" f SET "siegeId"=c.id FROM "Conquest" c WHERE f."targetId"=c."spaceObjectId" AND c."isActive" AND f.status IN ('EN_ROUTE','HOLDING') AND f."missionType" IN ('HOLD','CONQUER') AND f."siegeId" IS NULL;
UPDATE "FleetMovement" SET status='RETURNING',"returnArrivalTime"=NOW()+("arrivalTime"-"startTime") WHERE status='HOLDING' AND "targetOwner" IS NOT NULL AND "siegeId" IS NULL AND "guardUntil" IS NULL;
COMMIT;
