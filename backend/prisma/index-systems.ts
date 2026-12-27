import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { prisma } from "../src/lib/prisma";
import { indexLegacySystems } from "../src/modules/map/legacy";

async function upgrade() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT to_regclass('"SolarSystem"') AS systems`);
    if (!rows[0].systems) {
      // PostgreSQL must commit the enum addition before any STAR can be inserted.
      await client.query(readFileSync(join(__dirname, "solar-systems.sql"), "utf8"));
    }
    await client.query(readFileSync(join(__dirname, "planet-types.sql"), "utf8"));
  } finally {
    await client.end();
  }
  const count = await prisma.$transaction(indexLegacySystems, { timeout: 120000 });
  console.log("Indexed solar systems:", count);
}

upgrade()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
