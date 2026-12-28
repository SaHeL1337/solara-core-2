# Balance Lab

Open **Admin panel → Balance Lab** at `/admin/balance`. Both sides start with a fresh simulated planet. Running the lab never reads a player's planet or advances the game clock. Only **Save revision** writes to the shared admin library.

## First comparison

1. Leave both sides on Standard, Balanced and Harvester. Compare Active and Casual for seven days with seed 42. Check first research, first mining return, expansion readiness and hours lost to full storage or an empty construction queue.
2. Use **Copy A to B** to compare identical starts. In **Settings**, edit one value on B, such as mine cost growth. Use **Differences** to review changes, then run again. The digest next to the editor identifies the base rules.
3. **Curves** shows each building level, research cost and shipyard duration. Time to fund takes the slowest required material from empty stores, with all mines at the previous level and no bonuses. It excludes construction time.
4. **Play styles → Run all 24** compares every strategy and activity schedule using A's preset and class. Repeat with other seeds to separate lucky mining discoveries from consistent trends. Compare points within one preset because prices affect the score.
5. Rename a draft to start a new series. Saving under the same name appends a numbered revision. Drafts are local to the page and are discarded on reload or preset replacement. Export a preset to reproduce its rules. Download a comparison for its settings, timelines and results.

## What the simulator models

- Development uses the existing generous test start. Standard is a proposed low-level start. Experimental changes its mine growth and mining rate. Speed accelerates several production and queue rates. These are comparison scenarios, without any claim that their pacing is balanced.
- The model advances to decisions, affordability, visits, completions, returns and report samples. Sampling cannot trigger an order. Whole-unit income carries fractional production between steps. Live worker latency and stock rounding on database writes can shift actual timings.
- Casual, Active and Dedicated begin with ten minutes online. Later visits last five minutes and start at equal intervals within the first sixteen hours of each day. There are 3, 6 or 16 total visits per day. Optimizer is always online and reacts to events. It uses the chosen strategy without solving for the optimal play sequence.
- Each strategy has a bounded build order, a target fleet and a research priority. It reserves materials for the next construction or a priority ship, and exchanges surplus for research and the next license. A single ship batch runs at a time. Housing and storage upgrades are inserted when needed. Strategy details live in `../../modules/balance/scenarios.ts`. Scheduled players place orders manually. Automation unlocks carry no extra activity in this model.
- A single fleet mines solo fields 5–30 units away. Each return starts a rarity-dependent cooldown for the next field. Field and discovery draws use independent pseudorandom sequences. Production overflow and discarded cargo count as lost materials. Flux discovery uses all ore hauled.
- Fleet stats are raw ship totals. Raider and Turtle show fleet investment. The simulation includes no loot, casualties, travel to other planets, freight, combat, NPCs or actual expansion. Expansion readiness means holding a Colony Ship and the Flux to buy a second planet license. Seeded assets count at time zero. Government Building speed has no effect in the current order code or here.
- Warnings check starting stock, seeded population, individual price limits and other obvious blockers. A clean report does not prove that every order is reachable. A stalled strategy may have viable alternatives. The timeline retains the first 60 and last 40 completion events for long games.

## Deployment and reproducibility

Existing databases need the one-time additive `backend/prisma/balance.sql` migration. Fresh schemas include `BalanceRevision`. The library is append-only. Workers receive a bounded numeric snapshot and never load the database client. The API limits runs to 90 days, two concurrent workers per process, ten seconds per worker and 100,000 event steps per planet.

Live services read `active.json` at startup through this directory's `index.ts`. The empty settings file selects the original source rules. To adopt a preset, review the exported `active.json` in version control, test on a separate world, and rebuild and deploy both the API and worker with the same file. Review existing queue durations, stored capacities, any hardcoded help text and score changes before rollout. Starting grants apply when creating a home. A rules change never reconciles existing planets automatically. Keep the previous file and image pair for rollback.

Snapshots contain the schema number, base rules digest, name and all allowed numbers. Authentication configuration is excluded. No formula strings are accepted from the editor. A change to the base data or parameter catalog can invalidate an old revision. Replay that revision with the matching source version or explicitly port and retest its settings. Keep the code revision with reports when comparing strategy changes.
