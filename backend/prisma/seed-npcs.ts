import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { seedNpcs } from "../src/modules/npcs/seed";

seedNpcs()
  .then((plan) => console.log("NPC commanders", JSON.stringify(plan)))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
