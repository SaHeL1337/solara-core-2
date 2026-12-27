# Solar systems

For an existing PostgreSQL universe, back up the database and stop the API and worker before updating them. From the backend directory with DATABASE_URL set to the intended game database, run:

```sh
npm run galaxy:upgrade
```

The command regenerates the Prisma client, installs the additive schema in solar-systems.sql, then attaches existing planets and nearby asteroid fields to stars in free grid cells. It preserves IDs, names, balances, timestamps, and coordinates. It is safe to rerun after an interrupted backfill. Restart the API and worker with the updated code and serve the rebuilt frontend. Older clients do not understand the STAR enum.

For a new empty database, use the normal Prisma schema setup (`npx prisma db push` and `npx prisma generate`). Signup generates a sector. Do not run reset.ts to upgrade a universe.

Galaxy view shows stars and isolated hazards. Systems view shows individual orbits. In older, denser regions, pan to a star or choose View system to reveal its neighbourhood. Tactical zoom exposes all original targets.

The upgrade also runs `planet-types.sql` to preserve the art previously shown on the map. Existing colonies keep their banded appearance. New planets draw a type when their sector is created. Rerunning the upgrade leaves assigned types unchanged, including after conquest.
