BEGIN;
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "riftJoinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Wormhole" ADD COLUMN     "lastTickAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "nextWaveAt" TIMESTAMP(3),
ADD COLUMN     "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "RiftContribution" (
    "wormholeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "work" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "minutes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "strengthMinutes" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reward" INTEGER NOT NULL DEFAULT 0,
    "tier" INTEGER,
    "solo" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "RiftContribution_pkey" PRIMARY KEY ("wormholeId","userId")
);

-- CreateTable
CREATE TABLE "RiftRaid" (
    "id" TEXT NOT NULL,
    "wormholeId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "launchedAt" TIMESTAMP(3) NOT NULL,
    "arrivesAt" TIMESTAMP(3) NOT NULL,
    "strength" INTEGER NOT NULL,
    "result" TEXT,

    CONSTRAINT "RiftRaid_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RiftContribution_userId_closedAt_idx" ON "RiftContribution"("userId", "closedAt");

-- CreateIndex
CREATE INDEX "RiftRaid_wormholeId_result_idx" ON "RiftRaid"("wormholeId", "result");

-- CreateIndex
CREATE INDEX "RiftRaid_ownerId_launchedAt_idx" ON "RiftRaid"("ownerId", "launchedAt");

-- AddForeignKey
ALTER TABLE "RiftContribution" ADD CONSTRAINT "RiftContribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Retire pre-event markers, but never interrupt a legacy operation or strand a fleet.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "FleetMovement" f JOIN "Wormhole" w ON w.id=f."targetId"
 WHERE f.status IN ('EN_ROUTE','HOLDING'))
 OR EXISTS (SELECT 1 FROM "Conquest" c JOIN "Wormhole" w ON w.id=c."spaceObjectId" WHERE c."isActive")
 THEN RAISE EXCEPTION 'Finish existing wormhole missions before migrating'; END IF;
END $$;
UPDATE "Wormhole" SET "isClosed"=true WHERE NOT "isClosed";
COMMIT;
