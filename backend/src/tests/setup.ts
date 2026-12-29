import { prisma } from "../lib/prisma"; // Your Prisma singleton
import { beforeAll, beforeEach } from "vitest";

// Clear all tables to ensure test isolation
const resetDb = async () => {
  const transactions = [
    prisma.universeRecord.deleteMany(),
    prisma.botEntry.deleteMany(),
    prisma.botPilot.deleteMany(),
    prisma.botChange.deleteMany(),
    prisma.botSetting.deleteMany(),
    prisma.provocation.deleteMany(),
    prisma.balanceRevision.deleteMany(),
    prisma.marketOffer.deleteMany(),
    prisma.freight.deleteMany(),
    prisma.riftRaid.deleteMany(),
    prisma.riftContribution.deleteMany(),
    prisma.fluxTrade.deleteMany(),
    prisma.fleetShip.deleteMany(),
    prisma.fleetResource.deleteMany(),
    prisma.fleetMovement.deleteMany(),
    prisma.planetShip.deleteMany(),
    prisma.shipQueue.deleteMany(),
    prisma.buildingQueue.deleteMany(),
    prisma.planetBuilding.deleteMany(),
    prisma.scanReport.deleteMany(),
    prisma.message.deleteMany(),
    prisma.researchedNode.deleteMany(),
    prisma.researchQueue.deleteMany(),
    prisma.conquest.deleteMany(),
    prisma.tag.deleteMany(),
    prisma.planetTemplate.deleteMany(),
    prisma.planet.deleteMany(),
    prisma.spaceObject.deleteMany(),
    prisma.user.deleteMany(),
  ];
  await prisma.$transaction(transactions);
};

beforeEach(async () => {
  await resetDb();
});
