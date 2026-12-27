BEGIN;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "colonyLicenses" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Planet" ADD COLUMN IF NOT EXISTS "planId" TEXT,
 ADD COLUMN IF NOT EXISTS "autoBuild" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS "autoShips" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS "nextAutomation" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Planet_ownerId_idx" ON "Planet"("ownerId");
CREATE INDEX IF NOT EXISTS "Planet_nextAutomation_idx" ON "Planet"("nextAutomation");
CREATE INDEX IF NOT EXISTS "FleetMovement_userId_missionType_status_idx" ON "FleetMovement"("userId","missionType",status);
CREATE INDEX IF NOT EXISTS "FleetMovement_originId_status_idx" ON "FleetMovement"("originId",status);
CREATE INDEX IF NOT EXISTS "FleetMovement_targetOwner_status_idx" ON "FleetMovement"("targetOwner",status);
CREATE INDEX IF NOT EXISTS "FleetMovement_status_arrivalTime_idx" ON "FleetMovement"(status,"arrivalTime");
CREATE INDEX IF NOT EXISTS "FleetMovement_status_returnArrivalTime_idx" ON "FleetMovement"(status,"returnArrivalTime");
CREATE INDEX IF NOT EXISTS "FleetShip_fleetMovementId_idx" ON "FleetShip"("fleetMovementId");
CREATE INDEX IF NOT EXISTS "FleetResource_fleetMovementId_idx" ON "FleetResource"("fleetMovementId");
CREATE INDEX IF NOT EXISTS "Conquest_initiatorId_isActive_idx" ON "Conquest"("initiatorId","isActive");
CREATE INDEX IF NOT EXISTS "BuildingQueue_planetId_status_idx" ON "BuildingQueue"("planetId",status);
CREATE INDEX IF NOT EXISTS "BuildingQueue_status_finishedAt_idx" ON "BuildingQueue"(status,"finishedAt");
CREATE INDEX IF NOT EXISTS "ShipQueue_planetId_status_idx" ON "ShipQueue"("planetId",status);
CREATE INDEX IF NOT EXISTS "ShipQueue_status_startedAt_idx" ON "ShipQueue"(status,"startedAt");
CREATE INDEX IF NOT EXISTS "RiftRaid_targetId_result_idx" ON "RiftRaid"("targetId",result);
-- Preserve existing holdings and campaigns. Safe to run again after purchases or losses.
UPDATE "User" u SET "colonyLicenses" = GREATEST(u."colonyLicenses",
 (SELECT count(*) FROM "Planet" WHERE "ownerId"=u.id) +
 (SELECT count(*) FROM "FleetMovement" WHERE "userId"=u.id AND "missionType"='CONQUER' AND status='EN_ROUTE') +
 (SELECT count(*) FROM "Conquest" WHERE "initiatorId"=u.id AND "isActive"))
 WHERE u.id <> 'SYSTEM';
COMMIT;
