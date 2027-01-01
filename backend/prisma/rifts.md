# Regional wormholes

For an existing galaxy still on the legacy conquest schema, back up PostgreSQL and stop the API and worker before applying `rifts.sql` once with `psql -v ON_ERROR_STOP=1`. The migration rolls back if a legacy wormhole still has an active conquest, inbound fleet or stationed fleet. Let those missions finish before retrying. It preserves the old objects as closed markers and sets the start time for existing commanders’ shared 48-hour attack protection. Fresh installations using the current Prisma schema already have these columns and tables.

Run the API and worker with the same generated Prisma client. The first spawn check runs on the first worker tick and repeats every five minutes. New sectors should keep `wormholesPerPlayer` at zero. The worker places rifts near settled planets and reserves the region for 48 hours after closure or expiry.

## Counterattack upgrade

Back up the database before applying `rift-battles.sql` once with `psql -v ON_ERROR_STOP=1`. The migration only adds fields. Existing operations receive signature -1 and retain the original peaceful sealing and 80/20 rewards. Deploy the API, worker, bots and frontend together. Fresh installations already have the new fields.

## Tuning

`src/modules/rifts/operation.ts` contains the shared forecast and settlement simulator. The opening roll is 70% level 1, 25% level 2, 5% level 3. The starting tier advances the event clock without falsifying the public opening date. A direct level 3 opening waits two hours before its first raid. The signature fixes effort and enemy variation at 80–120% and adjusts the base pool by their mean.

The attack strength of ships on site is capped at 10% of the seal per minute. Encounter markers divide a level into 2, 3, 4, 5 or 10 segments. Only markers ahead of the current progress trigger. Passing a marker runs one pooled defensive battle. If invaders survive, the next arriving ships fight as attackers. Survivors continue sealing and dead crew slots are released at the origin. A draw clears both sides. The worker keeps the latest 30 battles with the wormhole. Recall settles due events under the same row lock.

At closure, 60% follows sealing work, 30% rewards victories and 10% is shared among commanders who sealed 1% or contributed 1,800 strength-minutes over ten or more minutes. Each combat award is weighted by enemy firepower. Defense credit uses the incoming weapon mix and is capped per commander across all origins. Unclaimed categories revert to sealing work. Integer rounding conserves the pool. Expiry pays nothing.

Raids can launch from level three. A commander can be targeted at most once in six hours. Travel takes 30 minutes plus one minute per light year, rounded to the nearest minute. Each level of Planetary Defense adds 300 defense. Each stationed warship adds the mean of its two defense scores. Losses scale with the shortfall and round down per resource and ship type. Closing a rift cancels raids that have yet to land.

## Verification

Run the backend tests only on a disposable PostgreSQL database. The test setup clears game tables. The event tests in `src/modules/rifts/rifts.test.ts` use simulated time and cover concurrency, cooperation, beginner protection, expiry, regional cooldown, raid defense, recall and daily payouts.
