-- AlterTable
ALTER TABLE "Planet" ADD COLUMN     "marketRoom" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "MarketOffer" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "makerId" TEXT NOT NULL,
    "makerName" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "give" TEXT NOT NULL,
    "giveAmount" INTEGER NOT NULL,
    "want" TEXT NOT NULL,
    "wantAmount" INTEGER NOT NULL,
    "maxSeconds" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "phase" TEXT NOT NULL DEFAULT 'OPEN',
    "takerId" TEXT,
    "takerName" TEXT,
    "targetId" TEXT,
    "targetName" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "arrivesAt" TIMESTAMP(3),
    "sourceReturn" TIMESTAMP(3),
    "targetReturn" TIMESTAMP(3),
    "reason" TEXT,

    CONSTRAINT "MarketOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketOffer_phase_arrivesAt_idx" ON "MarketOffer"("phase", "arrivesAt");

-- CreateIndex
CREATE INDEX "MarketOffer_sourceId_phase_idx" ON "MarketOffer"("sourceId", "phase");

-- CreateIndex
CREATE INDEX "MarketOffer_targetId_phase_idx" ON "MarketOffer"("targetId", "phase");

-- CreateIndex
CREATE INDEX "MarketOffer_makerId_createdAt_idx" ON "MarketOffer"("makerId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketOffer_takerId_acceptedAt_idx" ON "MarketOffer"("takerId", "acceptedAt");

-- CreateIndex
CREATE INDEX "MarketOffer_sourceReturn_idx" ON "MarketOffer"("sourceReturn");

-- CreateIndex
CREATE INDEX "MarketOffer_targetReturn_idx" ON "MarketOffer"("targetReturn");

-- CreateIndex
CREATE UNIQUE INDEX "MarketOffer_makerId_requestId_key" ON "MarketOffer"("makerId", "requestId");

