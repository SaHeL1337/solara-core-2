-- AlterTable
ALTER TABLE "User" ADD COLUMN     "freightCheck" TIMESTAMP(3),
ADD COLUMN     "freightPaused" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Planet" ADD COLUMN     "freightGroup" TEXT,
ADD COLUMN     "freightRole" TEXT NOT NULL DEFAULT 'off',
ADD COLUMN     "freightStatus" TEXT;

-- CreateTable
CREATE TABLE "Freight" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "originId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "cargo" JSONB NOT NULL,
    "delivered" JSONB,
    "returned" JSONB,
    "phase" TEXT NOT NULL DEFAULT 'OUTBOUND',
    "reason" TEXT,
    "launchedAt" TIMESTAMP(3) NOT NULL,
    "arrivesAt" TIMESTAMP(3) NOT NULL,
    "returnsAt" TIMESTAMP(3) NOT NULL,
    "dueAt" TIMESTAMP(3),

    CONSTRAINT "Freight_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Freight_dueAt_idx" ON "Freight"("dueAt");

-- CreateIndex
CREATE INDEX "Freight_userId_phase_dueAt_idx" ON "Freight"("userId", "phase", "dueAt");

-- CreateIndex
CREATE INDEX "Freight_originId_dueAt_idx" ON "Freight"("originId", "dueAt");

-- CreateIndex
CREATE INDEX "Freight_destinationId_dueAt_idx" ON "Freight"("destinationId", "dueAt");

-- CreateIndex
CREATE INDEX "Freight_userId_launchedAt_idx" ON "Freight"("userId", "launchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Freight_userId_requestId_key" ON "Freight"("userId", "requestId");

-- CreateIndex
CREATE INDEX "User_freightCheck_idx" ON "User"("freightCheck");

-- AddForeignKey
ALTER TABLE "Freight" ADD CONSTRAINT "Freight_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
