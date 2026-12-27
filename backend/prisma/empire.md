# Empire management

## Upgrading an existing galaxy

Apply `backend/prisma/empire.sql` to the game database before starting the updated backend and worker. With the repository's Docker Compose services, run this from the repository root.

```sh
docker compose exec -T db psql -U user -d db -v ON_ERROR_STOP=1 < backend/prisma/empire.sql
```

The migration preserves every existing player's holdings, outbound colony expeditions and active sieges. It never reduces a purchased license count. If the previous API was accepting orders during the rollout, run the file once more after replacing it. The API and worker both need the regenerated Prisma client. New empty databases can use the current Prisma schema directly.

## Changing the rules

- Each pair in `src/config/game.json` under `licensePrices` specifies a planet number and the Flux price of that license. Keep planet numbers increasing. Prices interpolate between points. The power curve in `src/modules/empire/licenses.ts` continues beyond the last point.
- Capacity belongs to the account. The dispatch transaction locks the commander before checking availability. Arrival must switch from an outbound conquest to an active siege in a single transaction. Capture must end the siege and transfer ownership together. Reservations are calculated from those records.
- Tune placement, prerequisites, costs and durations of the five administration nodes in `src/config/techtree.json`. Keep node IDs stable for saved games. The worker checks research again before placing automatic orders.
- `src/modules/empire/holdings.ts` reads local stocks, queues and fleets at a shared time. The server applies filters, computes totals and returns 40 planets per page. The full filtered ID list and eligible fleet origins are requested only for bulk selection. A page still requires reading the owner's colony summaries.
- `src/modules/empire/orders.ts` handles local orders, batch previews, confirmations and automatic orders. The population field records **free** housing. Queueing spends it once. Finishing a ship or returning it home preserves that commitment. Count away ships and the unfinished part of each shipyard order when replenishing.
- `src/modules/empire/operations.ts` creates one normal movement for each origin in a single transaction. The worker resolves combat separately. Cargo and mining rewards use the delivery path in the job service. Empty military returns are batched in `src/modules/jobs/returns.ts`.

## Regression checks

The Vitest setup clears database tables. Use an isolated disposable PostgreSQL database for tests. The empire suite creates 1,000 planets, queues upgrades and ships, exchanges resources, completes queues, dispatches independent fleets and simulates empty returns. The timings are useful for comparing builds on the same machine. They exclude combat resolution and network latency.
