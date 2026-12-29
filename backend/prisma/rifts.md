# Regional wormholes

For an existing galaxy still on the legacy conquest schema, back up PostgreSQL and stop the API and worker before applying `rifts.sql` once with `psql -v ON_ERROR_STOP=1`. The migration rolls back if a legacy wormhole still has an active conquest, inbound fleet or stationed fleet. Let those missions finish before retrying. It preserves the old objects as closed markers and sets the start time for existing commanders’ shared 48-hour attack protection. Fresh installations using the current Prisma schema already have these columns and tables.

Run the API and worker with the same generated Prisma client. The first spawn check runs on the first worker tick and repeats every five minutes. New sectors should keep `wormholesPerPlayer` at zero. The worker places rifts near settled planets and reserves the region for 48 hours after closure or expiry.

## Tuning

`src/modules/rifts/rules.ts` defines the five tiers. Each cost is the strength-minutes needed for a full seal at that tier. Three fighters provide 180 strength, so a fresh level-one rift takes them 100 minutes. At most 10% can be sealed per minute. Progress survives threat increases and withdrawal. Only stationed fleets earn credit. The pool is set at the instant of closure.

The shared bonus requires 1% of the seal or ten minutes on station with at least 1,800 strength-minutes. Integer rounding can give a very small contributor zero Flux. If nobody qualifies, all Flux follows contribution. Unfinished rifts expire after 96 hours without paying.

Raids can launch from level three. A commander can be targeted at most once in six hours. Travel takes 30 minutes plus one minute per light year, rounded to the nearest minute. Each level of Planetary Defense adds 300 defense. Each stationed warship adds the mean of its two defense scores. Losses scale with the shortfall and round down per resource and ship type. Closing a rift cancels raids that have yet to land.

## Verification

Run the backend tests only on a disposable PostgreSQL database. The test setup clears game tables. The event tests in `src/modules/rifts/rifts.test.ts` use simulated time and cover concurrency, cooperation, beginner protection, expiry, regional cooldown, raid defense, recall and daily payouts.
