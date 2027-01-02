import { completed, deferred, startSampling } from "./modules/jobs/health";
import {settleMarket} from "./modules/market/settlement";
import {botsEnabled} from "./modules/bots/universe";
import {maintainNpcOffers} from "./modules/npcs/market";
import { settleFreight } from "./modules/freight/freight";
import { balanceDue } from "./modules/freight/balance";
import { startHighscores } from "./modules/statistics/highscores";
import { samplePopulation } from "./modules/statistics/population";
import { waitForDatabase } from "./lib/database-ready";
import { writeFile } from "node:fs/promises";
import { automate } from "./modules/empire/orders";
import { initializeFieldTimers } from "./modules/mining/mining.service";
import { maintainSites } from "./modules/frontier/sites";
import { sampleRegions } from "./modules/frontier/development";
import { maintainFields } from "./modules/mining/spawn";
import { advanceRifts, spawnRifts } from "./modules/rifts/events";
import { jobService } from "./modules/jobs/job.service";

const POLL_INTERVAL_MS = 5000;

async function startWorker() {
  await waitForDatabase();
  startHighscores();
  startSampling();
  console.log("Starting background worker...");

  await initializeFieldTimers().catch((error) =>
    console.error("Asteroid timer initialization failed", error),
  );
  let nextFieldCheck = 0;
  let nextRegionCheck = 0;
  let nextPopulationCheck = 0;
  let nextSpawnCheck = 0;
  // Keep economic batches independent from combat and mining ticks.
  let automating = false;
  let nextMarketCheck = 0;
  setInterval(async () => {
    if (automating) return;
    automating = true;
    let settled = true;
    try {
      try {
        await settleFreight();
      } catch (error) {
        settled = false;
        console.error("Freight delivery deferred", error);
      }
      try {
        await settleMarket();
        if (!botsEnabled() && Date.now() >= nextMarketCheck) {
          nextMarketCheck = Date.now()+600000;
          await maintainNpcOffers();
        }
      } catch(error) {
        settled = false;
        console.error("Market processing deferred", error);
      }
      if (settled) completed("settlement");
      else deferred("settlement");
      await automate();
      await balanceDue();
      completed("production");
    } catch (e) {
      deferred("production");
      console.error("Administration failed", e);
    } finally {
      automating = false;
    }
  }, 5000);
  // Opening builds can finish in ten seconds. Keep the indexed due check
  // separate so e.g. a long combat tick doesn't delay construction.
  let buildingTickRunning = false;
  setInterval(async () => {
    if (buildingTickRunning) return;
    buildingTickRunning = true;
    try {
      await jobService.processCompletedBuildings();
      completed("buildings");
    } catch (error) {
      deferred("buildings");
      console.error("Worker error processing buildings:", error);
    } finally {
      buildingTickRunning = false;
    }
  }, 1000);

  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      try {
        await jobService.processCompletedShips();
        completed("ships");
      } catch (error) {
        deferred("ships");
        console.error("Worker error processing ships:", error);
      }

      try {
        await jobService.processCompletedResearch();
      } catch (error) {
        console.error("Worker error processing research:", error);
      }

      try {
        await jobService.processFleetMovements();
      } catch (error) {
        console.error("Worker error processing fleet movements:", error);
      }

      try {
        await jobService.processConquestTicks();
      } catch (error) {
        console.error("Worker error processing conquest ticks:", error);
      }
      const now = new Date();
      if (+now >= nextRegionCheck) {
        nextRegionCheck = +now + 60000;
        await sampleRegions(now).catch(error=>console.error("Region sampling failed",error));
      }
      if (+now >= nextPopulationCheck) {
        nextPopulationCheck = +now + 15000;
        await samplePopulation(now).catch((error) =>
          console.error("Could not check online record", error),
        );
      }
      if (+now >= nextFieldCheck) {
        nextFieldCheck = +now + 30000;
        try {
          await maintainFields(now);
          await maintainSites(now);
        } catch (e) {
          console.error("Map population failed", e);
        }
      }
      await advanceRifts(now);
      if (+now >= nextSpawnCheck) {
        await spawnRifts(now);
        nextSpawnCheck = +now + 5 * 60 * 1000;
      }
      completed("worker");
      if (process.env.WORKER_HEARTBEAT) {
        await writeFile(process.env.WORKER_HEARTBEAT, String(Date.now()));
      }
    } catch (error) {
      console.error("Worker tick failed", error);
    } finally {
      running = false;
    }
  }, POLL_INTERVAL_MS);
}

startWorker();
