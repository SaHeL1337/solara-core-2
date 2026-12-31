-- AlterTable
ALTER TABLE "SpaceObject" ADD COLUMN     "discoveredBy" TEXT,
ADD COLUMN     "discoveryOrigin" TEXT;

-- AlterTable
ALTER TABLE "FleetMovement" ADD COLUMN     "expedition" JSONB,
ADD COLUMN     "expeditionSeconds" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "SpaceObject_discoveredBy_siteEnds_idx" ON "SpaceObject"("discoveredBy", "siteEnds");

