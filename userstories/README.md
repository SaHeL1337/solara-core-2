# Early game, logistics, colonies and rival commanders

The [first freight draft](01-freight.md) and [player market](07-player-trade.md) are playable. The other stories are proposals for future development. The in-game wiki describes the live game. All numbers below are starting values for playtests.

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
| 7 | [Player market](07-player-trade.md) | Post a standing offer and swap resources with a neighbour in one click, with Flux optional | Trading Hub freight, cargo reservations and simultaneous settlement |

Freight and signals can be developed independently. Start with one delivery contract and one signal type before expanding either catalog. Automatic balancing, pirate patrols and additional event types can ship separately.

## Rival commanders

[10 · Autonomous commanders](10-bots.md) describes [rivals players can outgrow](10-bots.md#rivals-players-can-outgrow). The first benchmark is a profitable race for shared asteroids. Bots start from registration, play in sessions and can lose everything. [Admin controls](10-bots.md#admin-controls) let us inspect choices and test changes.

[11 · Regional rivals](11-regional-rivals.md) covers defensive adaptation, profitable counterraids, competitive pilots and the fortified combat playtest.

For each new gameplay story, describe [how bots can use it](10-bots.md#when-the-game-changes), what happens if it goes away during a decision, and what the [decision journal](10-bots.md#decision-journal) should show. Reuse an existing activity module when the new content has familiar effects. Test whether a player can [repeatedly trigger an expensive response](10-bots.md#recognisable-habits-without-guaranteed-reactions) with a cheap action.

## Colony experiments

These are independent design trials, outside the delivery order above. Test one change at a time.

- [Growing colonies and replacing crews](08-population.md) explores gradual housing occupancy, keeping reserves and making fleet losses matter. First reconcile the starting housing and ship counts.
- [Power, pollution and planetary character](09-planetary-power.md) explores local power supply, visible environmental recovery and the influence of stars and terrain. Try the grid before adding weather.

**Flight fuel is deferred.** Ordinary travel already commits ships and leaves their origin less defended. A launch fee would discourage exploration, small mining trips and helping neighbours. Keep normal departures, recalls and returns free. If long-distance response times become a problem, test an optional isotope boost on outbound flights with the amount spent and time saved shown together. First check whether the boost would invalidate incoming warnings, coordinated arrivals or the defender's opportunity to react. Do not introduce a separate fuel resource.

## Boundaries for every story

- Materials stay local. Flux stays global. Ships consume housing at home and always belong to their origin. No permanent ship transfers, new currency, player stamina meter or cargo ship research.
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
