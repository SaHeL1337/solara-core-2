BEGIN;
-- AlterEnum
ALTER TYPE "FleetMovementStatus" ADD VALUE 'OPERATING';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "discoveryProgress" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "FleetMovement" ADD COLUMN     "cargoLimit" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "departedAt" TIMESTAMP(3),
ADD COLUMN     "discoveryWeight" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "minedFlux" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "miningGrade" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "miningRate" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "operateAt" TIMESTAMP(3),
ADD COLUMN     "recovery" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Asteroid" (
    "id" TEXT NOT NULL,
    "composition" TEXT NOT NULL,
    "rarity" INTEGER NOT NULL,
    "initial" INTEGER NOT NULL,
    "reserve" INTEGER NOT NULL,
    "depletedAt" TIMESTAMP(3),
    "respawnAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "Asteroid_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Asteroid_respawnAt_idx" ON "Asteroid"("respawnAt");

-- CreateIndex
CREATE INDEX "FleetMovement_missionType_status_targetId_idx" ON "FleetMovement"("missionType", "status", "targetId");

-- AddForeignKey
ALTER TABLE "Asteroid" ADD CONSTRAINT "Asteroid_id_fkey" FOREIGN KEY ("id") REFERENCES "SpaceObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve existing deposits, including the material held back for debris.
INSERT INTO "Asteroid"(id,composition,rarity,initial,reserve,"depletedAt","respawnAt")
SELECT id,CASE WHEN titanium>silicate+isotope THEN 'Metallic' WHEN silicate>titanium+isotope THEN 'Crystalline'
WHEN isotope>titanium+silicate THEN 'Radioactive' ELSE 'Mixed' END,
CASE WHEN percentile < 0.60 THEN 0 WHEN percentile < 0.85 THEN 1
 WHEN percentile < 0.95 THEN 2 WHEN percentile < 0.99 THEN 3 ELSE 4 END,
titanium+silicate+isotope,(titanium+silicate+isotope)/10,
CASE WHEN titanium+silicate+isotope=0 THEN now() END,
CASE WHEN titanium+silicate+isotope=0 THEN now() END
FROM (SELECT id,titanium,silicate,isotope,
 percent_rank() OVER(ORDER BY titanium+silicate+isotope,id) AS percentile
 FROM "SpaceObject" WHERE type='ASTEROID') legacy;
UPDATE "FleetMovement" SET "operateAt"="arrivalTime"-"scanSeconds"*interval '1 second'
 WHERE "missionType"='SCAN' AND status='EN_ROUTE';
COMMIT;
