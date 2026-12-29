# Solar systems

For an existing PostgreSQL universe, back up the database and stop the API and worker before updating them. From the backend directory with DATABASE_URL set to the intended game database, run:

```sh
npm run galaxy:upgrade
```

The command regenerates the Prisma client, installs the additive schema in solar-systems.sql, then attaches existing planets and nearby asteroid fields to stars in free grid cells. It preserves IDs, names, balances, timestamps, and coordinates. It is safe to rerun after an interrupted backfill. Restart the API and worker with the updated code and serve the rebuilt frontend. Older clients do not understand the STAR enum.

For a new empty database, use the normal Prisma schema setup (`npx prisma db push` and `npx prisma generate`). Signup generates a sector. Do not run reset.ts to upgrade a universe.

The Galaxy view uses a summary per star. Sector view adds hazards and regional belts. Systems view shows the planets. The closest Tactical view shows individual orbits.

## Migrating the compact playtest grid

Fresh worlds use spiral placement automatically. For the one-time move from the 32 ly compact grid, use the built backend image and a verified backup. Stop API, worker and bots to avoid orders during relocation. Run `node dist/scripts/reshape-galaxy.js` for a transactional preview that rolls back. Add `--apply` to commit. Restart the services after the move. The script refuses already shared systems, non-grid layouts and active sieges.

Existing human systems anchor the chart. The script swaps orbital locations of bot homes and neutral planets, moves the other objects and updates active fleet destination coordinates. Object IDs, planet types, owners, stock and order times stay intact. Old coordinate links and coordinates in historical messages may point elsewhere. A bot with an unexecuted proposal will observe its new surroundings before placing an order.

The upgrade also runs `planet-types.sql` to preserve the art previously shown on the map. Existing colonies keep their banded appearance. New planets draw a type when their sector is created. Rerunning the upgrade leaves assigned types unchanged, including after conquest.
