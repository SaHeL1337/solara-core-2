BEGIN;
-- CreateEnum
CREATE TYPE "StellarClass" AS ENUM ('YELLOW_DWARF', 'RED_DWARF', 'WHITE_STAR', 'BLUE_GIANT', 'NEUTRON_STAR');

-- AlterEnum
ALTER TYPE "SpaceObjectType" ADD VALUE 'STAR';

-- AlterTable
ALTER TABLE "SpaceObject" ADD COLUMN     "systemId" TEXT;

-- CreateTable
CREATE TABLE "SolarSystem" (
    "id" TEXT NOT NULL,
    "stellarClass" "StellarClass" NOT NULL,
    "legacy" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SolarSystem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpaceObject_systemId_idx" ON "SpaceObject"("systemId");

-- AddForeignKey
ALTER TABLE "SolarSystem" ADD CONSTRAINT "SolarSystem_id_fkey" FOREIGN KEY ("id") REFERENCES "SpaceObject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceObject" ADD CONSTRAINT "SpaceObject_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "SolarSystem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
COMMIT;
