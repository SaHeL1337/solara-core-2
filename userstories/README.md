# Early game and Trading Hub backlog

These are proposals for future development. The in-game wiki describes the live game. All numbers below are starting values for playtests.

A commander with one planet should have a reason to look around the map, use a small fleet and make an interesting decision. Someone who logs out overnight should miss an opportunity without taking a penalty. A commander with 500 planets should be able to set a policy once.

## What to build first

| Order | Story | First playable result | Depends on |
| --- | --- | --- | --- |
| 1 | [Freight and automatic balancing](01-freight.md) | Send starting materials to a new colony, then automate surplus deliveries | Existing Trading Hub, planet stocks, ownership and travel |
| 2 | [Contracts](02-contracts.md) | A single-planet player can deliver supplies for Flux | Manual freight |
| 3 | [Signals and expeditions](03-signals.md) | Scan a nearby signal and choose a recovery mission | Existing probes and mobile map |
| 4 | [Pirate outposts](04-pirates.md) | Scout and raid a temporary defended target | Temporary map sites and existing combat |
| 5 | [Public wreckage](05-wreckage.md) | Anyone can race to salvage a randomly placed post-battle wreck | Temporary sites, combat losses and shared mining |
| 6 | [Regional events](06-events.md) | A passing meteor shower changes what is worth doing nearby | Temporary sites and asteroid mining |
| 7 | [Player trade](07-player-trade.md) | Deliver a priced shipment to another player using Flux | Freight and reliable contract settlement |

Freight and signals can be developed independently. Start with one delivery contract and one signal type before expanding either catalog. Automatic balancing, pirate patrols and additional event types can ship separately.

## Boundaries for every story

- Materials stay local. Flux stays global. Ships consume housing at home and always belong to their origin. No permanent ship transfers, new currency, energy meter or cargo ship research.
- Early opportunities use existing places in the UI. Map for discovery, Trading for logistics, Overview for active work, Messages for results. Use the same actions on mobile without hover.
- Show a preview with the origin, commitment, arrival, expected outcome and uncertainty. Recheck all costs, range, ownership and availability on the server when confirming.
- One shared site has one inventory. A scan is private intelligence with a timestamp. Sharing a location never publishes the report. Competition over a site does not silently start PvP.
- Use server times and durable records. Resolve arrivals and expiry in timestamp order, with a stable tie breaker. A retried worker tick, duplicate click or restart must never duplicate cargo, rewards, losses or spawns.
- A map link identifies one occurrence. A stale link says what happened and opens the area. A replacement at the same coordinates has a different identity.
- Do not award building, unit or research points for these activities. Keep logistics out of mining, fleet launches and raid loot. Track salvage separately. Count newly issued contract Flux once. Player payments only move existing Flux.
- No daily checklist, colony click events, collectible archive or scripted adventure chains in this scope.

## Temporary map sites

Reuse the map's coordinate allocation lock and spacing rules. Reserve new sites in the same transaction that checks planets, stars, asteroids, anomalies, rifts and other temporary sites. Include occupied orbits and the marker's visible footprint at system zoom. Concurrent spawns must never overlap. Use bounded placement attempts and retry later if the area is full.

Show individual markers at local zoom, with a filter for each activity. At galaxy zoom show only regional events. Expired sites disappear from dispatch immediately. Keep enough history for reports, in-flight fleets and shared links. Generate sites by populated region, with a shared density limit independent of planet count. Process due work in batches and query visible map bounds.

## First playtest

Give two new commanders a starter planet each in the same area. One trades and investigates, the other fights and salvages. Can each find a useful activity without a tutorial, understand the risk before committing, and tell why a rival got there first? Repeat with an older empire nearby. Record time to first useful reward, empty trips, rewards per hour, map clutter and how often one empire claims every opportunity. Tune these before increasing event frequency.
