-- AlterTable
ALTER TABLE "CommanderPresence" ADD COLUMN     "previousVisit" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Chronicle" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "attacker" TEXT NOT NULL,
    "defender" TEXT NOT NULL,
    "names" JSONB NOT NULL,
    "started" TIMESTAMP(3) NOT NULL,
    "ended" TIMESTAMP(3) NOT NULL,
    "publish" TIMESTAMP(3),
    "siege" TEXT,
    "outcome" TEXT NOT NULL,
    "eliminated" BOOLEAN NOT NULL DEFAULT false,
    "milestone" BOOLEAN NOT NULL DEFAULT false,
    "tier" INTEGER NOT NULL DEFAULT 0,
    "contributors" JSONB NOT NULL DEFAULT '[]',
    "waves" INTEGER NOT NULL DEFAULT 0,
    "ships" INTEGER NOT NULL DEFAULT 0,
    "attackLoss" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "defenseLoss" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "damage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "loot" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "debris" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "Chronicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChronicleStep" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "origin" TEXT,
    "detail" JSONB NOT NULL,

    CONSTRAINT "ChronicleStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Chronicle_siege_key" ON "Chronicle"("siege");

-- CreateIndex
CREATE INDEX "Chronicle_publish_idx" ON "Chronicle"("publish");

-- CreateIndex
CREATE INDEX "Chronicle_kind_ended_idx" ON "Chronicle"("kind", "ended");

-- CreateIndex
CREATE INDEX "Chronicle_attacker_target_ended_idx" ON "Chronicle"("attacker", "target", "ended");

-- CreateIndex
CREATE INDEX "Chronicle_defender_ended_idx" ON "Chronicle"("defender", "ended");

-- CreateIndex
CREATE UNIQUE INDEX "ChronicleStep_reportId_position_key" ON "ChronicleStep"("reportId", "position");

-- AddForeignKey
ALTER TABLE "ChronicleStep" ADD CONSTRAINT "ChronicleStep_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Chronicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

